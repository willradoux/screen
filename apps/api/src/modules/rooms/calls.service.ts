import type { ChannelInfo, DiscordGateway } from '../../discord/gateway.js';
import type { VoiceCache } from '../../discord/voice-cache.js';
import type { SettingsRepo } from '../settings/settings.types.js';
import type { ParticipationRepo } from './participations.js';
import type { RoomRepo } from './rooms.types.js';

export interface CallInfo {
  id: string;
  name: string;
  /** Até `MAX_LISTED_MEMBERS` pessoas (para os avatares); o total real está em `memberCount`. */
  members: { userId: string; displayName: string | null; avatarUrl: string | null }[];
  /** Quantas pessoas estão na voz do Discord agora (o total, sem o corte de `members`). */
  memberCount: number;
  /** Sala de live aberta nessa call, se houver. */
  roomId: string | null;
  mediaState: 'ACTIVE' | 'IDLE' | null;
  /** Quantas pessoas estão dentro da sala do Screen (não na voz do Discord); `null` sem sala. */
  roomParticipants: number | null;
}

/** Quem está em cada call com live: alimenta o "status das calls" do site. */
/**
 * Canais na mesma ordem da lista do Discord: os sem categoria primeiro, depois cada categoria
 * (pela posição dela) com seus canais (pela posição de cada um). Empate: pelo ID, para a ordem
 * não mudar de uma chamada para outra.
 */
export function inDiscordOrder(channels: ChannelInfo[]): ChannelInfo[] {
  const categoryPos = new Map(
    channels.filter((c) => c.kind === 'category').map((c) => [c.id, c.position]),
  );
  const groupPos = (c: ChannelInfo) =>
    c.kind === 'category' ? c.position : c.parentId ? (categoryPos.get(c.parentId) ?? 0) : -1;
  return [...channels].sort(
    (a, b) =>
      groupPos(a) - groupPos(b) ||
      (a.kind === 'category' ? -1 : 0) - (b.kind === 'category' ? -1 : 0) ||
      a.position - b.position ||
      a.id.localeCompare(b.id),
  );
}

/** Quantas pessoas de cada call vêm com nome e avatar (cada uma é uma busca no Discord). */
export const MAX_LISTED_MEMBERS = 30;

export class CallsService {
  constructor(
    private readonly deps: {
      gateway: Pick<DiscordGateway, 'listChannels' | 'getMemberProfile' | 'afkChannelId'>;
      settings: SettingsRepo;
      cache: Pick<VoiceCache, 'membersIn'>;
      rooms: Pick<RoomRepo, 'findOpenLiveByChannel'>;
      participations: Pick<ParticipationRepo, 'countOpen'>;
      guildId: string;
    },
  ) {}

  /** Canais de voz das lives, na ordem do Discord (sem o canal AFK). */
  private async liveChannels(): Promise<ChannelInfo[]> {
    const s = await this.deps.settings.get(this.deps.guildId);
    if (!s.liveCategoryId && s.liveChannelIds.length === 0) return [];
    const channels = await this.deps.gateway.listChannels();
    // O canal AFK nunca vira live, mesmo dentro da categoria de lives.
    const afkChannelId = await this.deps.gateway.afkChannelId();
    return inDiscordOrder(channels).filter(
      (c) =>
        c.kind === 'voice' &&
        c.id !== afkChannelId &&
        (s.liveChannelIds.includes(c.id) || (s.liveCategoryId && c.parentId === s.liveCategoryId)),
    );
  }

  /**
   * Total de pessoas na voz das calls com live agora (a soma de `memberCount`). Só o número:
   * não busca nome nem avatar de ninguém.
   */
  async countInVoice(): Promise<number> {
    const calls = await this.liveChannels();
    return calls.reduce((sum, c) => sum + this.deps.cache.membersIn(c.id).length, 0);
  }

  async list(): Promise<CallInfo[]> {
    const calls = await this.liveChannels();

    return Promise.all(
      calls.map(async (c) => {
        const everyone = this.deps.cache.membersIn(c.id);
        const ids = everyone.slice(0, MAX_LISTED_MEMBERS);
        const members = await Promise.all(
          ids.map(async (userId) => {
            const p = await this.deps.gateway.getMemberProfile(userId).catch(() => null);
            return { userId, displayName: p?.displayName ?? null, avatarUrl: p?.avatarUrl ?? null };
          }),
        );
        const room = await this.deps.rooms.findOpenLiveByChannel(c.id);
        return {
          id: c.id,
          name: c.name,
          members,
          memberCount: everyone.length,
          roomId: room?.id ?? null,
          mediaState: room?.mediaState ?? null,
          roomParticipants: room ? await this.deps.participations.countOpen(room.id) : null,
        };
      }),
    );
  }
}
