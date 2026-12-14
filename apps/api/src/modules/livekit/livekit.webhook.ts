import { roleSchema, type Role } from '@screem/shared';
import type { VoiceCache } from '../../discord/voice-cache.js';
import type { RealtimeEmitter } from '../../realtime/emitter.js';
import type { Logger } from '../../shared/logger.js';
import type { ParticipationRepo } from '../rooms/participations.js';
import type { PresenceService } from '../rooms/presence.js';
import type { RoomRepo } from '../rooms/rooms.types.js';
import { opsLog } from '../../shared/ops-log.js';
import { metrics } from '../../observability/metrics.js';
import type { EgressUpdate, LiveKitEvent, LiveKitGateway } from './livekit.gateway.js';

export interface WebhookDeps {
  livekit: LiveKitGateway;
  rooms: RoomRepo;
  participations: ParticipationRepo;
  presence: PresenceService;
  realtime: RealtimeEmitter;
  cache: VoiceCache;
  logger: Logger;
  /** Andamento das gravações (eventos `egress_*`). */
  recordings?: { onEgress(info: EgressUpdate): Promise<void> };
  now?: () => Date;
}

/** O papel vem do metadata que NÓS colocamos no token; o cliente não consegue alterá-lo. */
function parseMetadata(metadata: string): { role: Role; avatarUrl: string | null } {
  try {
    const raw = JSON.parse(metadata) as { role?: unknown; avatarUrl?: unknown };
    const role = roleSchema.safeParse(raw.role);
    return {
      role: role.success ? role.data : 'MEMBER',
      avatarUrl: typeof raw.avatarUrl === 'string' ? raw.avatarUrl : null,
    };
  } catch {
    return { role: 'MEMBER', avatarUrl: null };
  }
}

/** Por quanto tempo lembrar de uma saída, para reconhecer um `participant_joined` atrasado. */
const RECENT_LEFT_MS = 10 * 60_000;

/**
 * Eventos do LiveKit. O webhook é informativo e idempotente: quem decide o acesso
 * é sempre o `join`. A única decisão tomada aqui é derrubar quem conectou sem
 * estar na call (token emitido antes de sair do canal).
 */
export class LiveKitWebhookHandler {
  private readonly now: () => Date;
  /**
   * Saídas recentes (`sala:pessoa` -> hora do evento). Guarda também as que não fecharam nada:
   * se o `participant_left` chega antes do `participant_joined` da mesma conexão, o banco não
   * tem nenhuma saída registrada.
   */
  private readonly recentLefts = new Map<string, number>();

  constructor(private readonly deps: WebhookDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Lança `InvalidWebhookError` se a assinatura for inválida. */
  async handle(rawBody: string, authHeader: string | undefined): Promise<void> {
    const event = await this.deps.livekit.verifyWebhook(rawBody, authHeader);
    metrics.webhookEvents.inc({ event: event.event });
    switch (event.event) {
      case 'participant_joined':
        return this.onJoined(event);
      case 'participant_left':
        return this.onLeft(event);
      case 'room_finished':
        return this.onRoomFinished(event);
      case 'egress_started':
      case 'egress_updated':
      case 'egress_ended':
        if (event.egress) await this.deps.recordings?.onEgress(event.egress);
        return;
      default:
        this.deps.logger.debug({ event: event.event }, 'evento do LiveKit ignorado');
    }
  }

  /** Hora do evento no LiveKit; sem ela, a hora em que chegou. */
  private eventTime(event: LiveKitEvent): Date {
    return event.createdAt ?? this.now();
  }

  private rememberLeft(roomName: string, userId: string, at: Date): void {
    const limit = this.now().getTime() - RECENT_LEFT_MS;
    for (const [key, time] of this.recentLefts) {
      if (time < limit) this.recentLefts.delete(key);
    }
    const key = `${roomName}:${userId}`;
    this.recentLefts.set(key, Math.max(this.recentLefts.get(key) ?? 0, at.getTime()));
  }

  /**
   * Já existe uma saída posterior a esta entrada? (webhooks fora de ordem). O `createdAt` do
   * LiveKit vem truncado em segundos: a entrada pode ter sido até 999 ms depois dele, então só
   * conta a saída que veio depois disso (na dúvida, abre; a conciliação fecha se sobrar).
   */
  private async leftAfter(roomName: string, userId: string, event: LiveKitEvent): Promise<boolean> {
    const latestJoin = event.createdAt ? event.createdAt.getTime() + 999 : this.now().getTime();
    const remembered = this.recentLefts.get(`${roomName}:${userId}`) ?? 0;
    if (remembered > latestJoin) return true;
    const stored = await this.deps.participations.lastLeftAt(roomName, userId);
    return stored !== null && stored.getTime() > latestJoin;
  }

  private async onJoined(event: LiveKitEvent): Promise<void> {
    const { roomName, participant } = event;
    if (!roomName || !participant) return;
    const at = this.eventTime(event);

    const room = await this.deps.rooms.findById(roomName);
    if (!room) return; // sala de outro sistema

    const { role, avatarUrl } = parseMetadata(participant.metadata);
    const userId = participant.identity;

    if (room.status !== 'OPEN') {
      await this.deps.livekit.removeParticipant(room.id, userId);
      return;
    }

    // Token antigo usado depois de sair da call: derruba na hora.
    if (
      room.type === 'LIVE' &&
      role === 'MEMBER' &&
      room.voiceChannelId &&
      !this.deps.cache.isInChannel(userId, room.voiceChannelId)
    ) {
      this.deps.logger.info({ roomId: room.id, userId }, 'conectou fora da call: removendo');
      await this.deps.livekit.removeParticipant(room.id, userId);
      return;
    }

    // Entrada que chegou depois da saída da mesma conexão: não reabre (ficaria órfã).
    if (await this.leftAfter(room.id, userId, event)) {
      this.deps.logger.info({ roomId: room.id, userId }, 'entrada atrasada (já saiu): ignorada');
      return;
    }

    const { participation, created } = await this.deps.participations.open({
      roomId: room.id,
      userId,
      displayName: participant.name || userId,
      avatarUrl,
      role,
      at,
    });
    if (!created) return;

    opsLog.info('Entrou na sala', `<@${userId}> entrou em "${room.title}".`, [
      { name: 'Sala', value: room.id },
    ]);
    this.deps.realtime.toRoom(room.id, 'participant:joined', {
      roomId: room.id,
      participant: {
        userId,
        displayName: participation.displayName,
        avatarUrl: participation.avatarUrl,
        role,
        isSpeaker: room.speakerIds.includes(userId),
      },
    });
  }

  private async onLeft(event: LiveKitEvent): Promise<void> {
    const { roomName, participant } = event;
    if (!roomName || !participant) return;
    // Reconexão: a conexão antiga foi trocada pela nova (mesma identidade).
    if (participant.leaveCause === 'duplicate') return;

    const userId = participant.identity;
    const at = this.eventTime(event);
    this.rememberLeft(roomName, userId, at);
    this.deps.presence.clearTimer(roomName, userId);
    const reason = participant.leaveCause === 'client' ? 'LEFT' : 'DISCONNECTED';
    const closed = await this.deps.participations.close(roomName, userId, reason, at);
    if (closed) {
      opsLog.info(
        'Saiu da sala',
        `<@${userId}> saiu da sala${reason === 'LEFT' ? '' : ' (conexão perdida)'}.`,
        [{ name: 'Sala', value: roomName }],
      );
      this.deps.realtime.toRoom(roomName, 'participant:left', { roomId: roomName, userId, reason });
    }
  }

  private async onRoomFinished(event: LiveKitEvent): Promise<void> {
    if (!event.roomName) return;
    // A sala do LiveKit fecha sozinha quando fica vazia; a sala do Screem não é
    // encerrada por isso (a live depende do canal de voz). Só fechamos o que sobrou.
    const closed = await this.deps.participations.closeAll(
      event.roomName,
      'DISCONNECTED',
      this.now(),
    );
    for (const p of closed) {
      this.deps.realtime.toRoom(event.roomName, 'participant:left', {
        roomId: event.roomName,
        userId: p.userId,
        reason: 'DISCONNECTED',
      });
    }
  }
}
