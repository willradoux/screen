import type { CallsService } from '../rooms/calls.service.js';
import type { RoomRepo } from '../rooms/rooms.types.js';

/** O que a página pública mostra: só números, nunca nome, avatar ou ID de ninguém. */
export interface PublicNow {
  /** Pessoas na voz das calls com live agora (o total real, sem o canal AFK). */
  inVoice: number;
  /** Salas de live abertas (a mesma regra do lobby). */
  liveRooms: number;
  /** `false` enquanto o bot do Discord inicia: aí os números vêm zerados. */
  ready: boolean;
}

/** Por quanto tempo a resposta fica guardada: a página pública não bate no Discord a cada visita. */
export const PUBLIC_NOW_TTL_MS = 15_000;

/** Números ao vivo da comunidade para a tela de login e a LP (sem login). */
export class PublicNowService {
  private cached: { value: PublicNow; at: number } | null = null;
  private pending: Promise<PublicNow> | null = null;

  constructor(
    private readonly deps: {
      calls: Pick<CallsService, 'countInVoice'>;
      rooms: Pick<RoomRepo, 'listOpenLive'>;
      guildId: string;
      /** Bot conectado e cache de voz montado. */
      ready: () => boolean;
      now?: () => Date;
      ttlMs?: number;
    },
  ) {}

  async get(): Promise<PublicNow> {
    // Bot iniciando: zeros, sem guardar (assim que ficar pronto, o número certo já aparece).
    if (!this.deps.ready()) return { inVoice: 0, liveRooms: 0, ready: false };
    const now = (this.deps.now?.() ?? new Date()).getTime();
    const ttl = this.deps.ttlMs ?? PUBLIC_NOW_TTL_MS;
    if (this.cached && now - this.cached.at < ttl) return this.cached.value;
    // Várias visitas ao mesmo tempo dividem uma única consulta.
    this.pending ??= this.compute(now).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async compute(at: number): Promise<PublicNow> {
    const [inVoice, live] = await Promise.all([
      this.deps.calls.countInVoice(),
      this.deps.rooms.listOpenLive(this.deps.guildId),
    ]);
    const value = { inVoice, liveRooms: live.length, ready: true };
    this.cached = { value, at };
    return value;
  }
}
