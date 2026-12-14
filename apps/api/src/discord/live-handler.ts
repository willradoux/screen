import { opsLog } from '../shared/ops-log.js';
import type { Logger } from '../shared/logger.js';
import { KeyedQueue, type Scheduler } from '../shared/scheduler.js';
import type { RoomAnnouncer } from '../modules/rooms/announcer.js';
import type { PresenceService } from '../modules/rooms/presence.js';
import type { RoomService } from '../modules/rooms/rooms.service.js';
import type { RoomRepo } from '../modules/rooms/rooms.types.js';
import type { SettingsRepo } from '../modules/settings/settings.types.js';
import type { DiscordGateway } from './gateway.js';
import type { VoiceCache } from './voice-cache.js';

export interface LiveHandlerDeps {
  gateway: DiscordGateway;
  settings: SettingsRepo;
  rooms: RoomRepo;
  roomService: RoomService;
  announcer: RoomAnnouncer;
  cache: VoiceCache;
  scheduler: Scheduler;
  logger: Logger;
  guildId: string;
  /** Tempo com o canal vazio antes de encerrar a live. */
  emptyEndSeconds: number;
  /** Quem saiu da call perde a live após a tolerância (Fase 5). */
  presence?: Pick<PresenceService, 'userLeftVoice' | 'userReturnedToVoice'>;
}

export interface VoiceChange {
  userId: string;
  oldChannelId: string | null;
  newChannelId: string | null;
}

/**
 * Transforma entradas e saídas nos canais de voz da categoria de lives em salas
 * e embeds. Ver docs/backend/bot-discord.md.
 */
export class LiveVoiceHandler {
  private readonly queue = new KeyedQueue();
  private readonly emptyTimers = new Map<string, unknown>();

  constructor(private readonly deps: LiveHandlerDeps) {}

  /** Um evento de `voiceStateUpdate` (já sem bots). */
  async handle(change: VoiceChange): Promise<void> {
    const { userId, oldChannelId, newChannelId } = change;
    this.deps.cache.set(userId, newChannelId);
    if (oldChannelId === newChannelId) return;

    if (newChannelId) {
      await this.queue.run(newChannelId, () => this.onJoin(newChannelId, userId));
    }
    if (oldChannelId) {
      await this.queue.run(oldChannelId, () => this.onLeave(oldChannelId, userId));
    }
  }

  /**
   * A call está habilitada para lives? Vale se foi escolhida no painel (`liveChannelIds`) ou se
   * está dentro da categoria configurada. O canal AFK do servidor nunca vale (o Discord joga
   * gente parada lá). Devolve o nome da call.
   */
  private async liveChannelName(channelId: string): Promise<string | null> {
    const settings = await this.deps.settings.get(this.deps.guildId);
    if (!settings.liveCategoryId && settings.liveChannelIds.length === 0) return null;
    if (channelId === (await this.deps.gateway.afkChannelId())) return null;
    const channel = await this.deps.gateway.getChannel(channelId);
    if (!channel || channel.kind !== 'voice') return null;
    const chosen = settings.liveChannelIds.includes(channelId);
    const inCategory =
      settings.liveCategoryId !== null && channel.parentId === settings.liveCategoryId;
    return chosen || inCategory ? channel.name : null;
  }

  private async onJoin(channelId: string, userId: string): Promise<void> {
    const name = await this.liveChannelName(channelId);
    if (!name) return;

    this.cancelEmptyTimer(channelId);
    const settings = await this.deps.settings.get(this.deps.guildId);
    const { room, created } = await this.deps.roomService.ensureLive({
      guildId: this.deps.guildId,
      channelId,
      title: `Live - ${name}`,
      maxParticipants: settings.maxParticipantsLive,
      openedBy: userId,
    });

    if (created) {
      opsLog.info('Live aberta', `<@${userId}> abriu a live "${name}" ao entrar na call.`, [
        { name: 'Sala', value: room.id },
      ]);
    }

    // Voltou para a call dentro da tolerância: continua na live.
    this.deps.presence?.userReturnedToVoice(room.id, userId);

    if (created || !room.announceMessageId) {
      // Sala nova (ou antiga sem mensagem, p.ex. canal de lives configurado depois).
      await this.publishSafely(room);
    } else {
      this.deps.announcer.scheduleRefresh(room.id);
    }
  }

  private async onLeave(channelId: string, userId: string): Promise<void> {
    const name = await this.liveChannelName(channelId);
    if (!name) return;
    const room = await this.deps.rooms.findOpenLiveByChannel(channelId);
    if (!room) return;

    await this.deps.presence?.userLeftVoice(room, userId);

    if (this.deps.cache.count(channelId) === 0) {
      await this.startEmptyTimer(channelId, room.id);
    } else {
      this.deps.announcer.scheduleRefresh(room.id);
    }
  }

  private async startEmptyTimer(channelId: string, roomId: string): Promise<void> {
    this.cancelEmptyTimer(channelId);
    const { emptyLiveEndSeconds } = await this.deps.settings.get(this.deps.guildId);
    const seconds = emptyLiveEndSeconds ?? this.deps.emptyEndSeconds;
    const handle = this.deps.scheduler.setTimeout(() => {
      this.emptyTimers.delete(channelId);
      void this.queue
        .run(channelId, async () => {
          // Confere de novo: alguém pode ter voltado no último instante.
          if (this.deps.cache.count(channelId) > 0) return;
          await this.deps.roomService.endRoom(roomId, 'VOICE_EMPTY');
        })
        .catch((err) => this.deps.logger.error({ err, roomId }, 'falha ao encerrar live vazia'));
    }, seconds * 1000);
    this.emptyTimers.set(channelId, handle);
  }

  private cancelEmptyTimer(channelId: string): void {
    const handle = this.emptyTimers.get(channelId);
    if (handle !== undefined) {
      this.deps.scheduler.clearTimeout(handle);
      this.emptyTimers.delete(channelId);
    }
  }

  private async publishSafely(room: Parameters<RoomAnnouncer['publish']>[0]): Promise<void> {
    try {
      await this.deps.announcer.publish(room);
    } catch (err) {
      this.deps.logger.error({ err, roomId: room.id }, 'falha ao enviar o embed da live');
    }
  }

  /**
   * Chamado ao iniciar: reconstrói o cache de voz e concilia as salas com a
   * realidade (o bot pode ter ficado fora do ar). Não duplica embeds.
   */
  async reconcile(): Promise<void> {
    this.deps.cache.replaceAll(await this.deps.gateway.listVoiceStates());
    const settings = await this.deps.settings.get(this.deps.guildId);
    const open = await this.deps.rooms.listOpenLive(this.deps.guildId);
    const afkChannelId = await this.deps.gateway.afkChannelId();

    for (const room of open) {
      const channelId = room.voiceChannelId;
      if (!channelId) continue;
      if (channelId === afkChannelId) {
        // Live aberta no canal AFK (de antes de ele ser ignorado): não deveria existir.
        this.deps.logger.info({ roomId: room.id }, 'live no canal AFK: encerrando');
        await this.deps.roomService.endRoom(room.id, 'CANCELED');
      } else if (this.deps.cache.count(channelId) === 0) {
        await this.deps.roomService.endRoom(room.id, 'VOICE_EMPTY');
      } else {
        await this.deps.announcer.refresh(room).catch((err) => {
          this.deps.logger.warn(
            { err, roomId: room.id },
            'falha ao atualizar embed na reconciliação',
          );
        });
      }
    }

    if (!settings.liveCategoryId && settings.liveChannelIds.length === 0) return;
    const openChannels = new Set(open.map((r) => r.voiceChannelId));
    for (const channelId of this.deps.cache.occupiedChannels()) {
      if (openChannels.has(channelId)) continue;
      const [first] = this.deps.cache.membersIn(channelId);
      if (first) await this.queue.run(channelId, () => this.onJoin(channelId, first));
    }
  }
}
