import type { Env } from '../../config/env.js';
import { decrypt, encrypt, randomToken, sha256, sign, unsign } from '../../shared/crypto.js';
import { AppError, unauthenticated } from '../../shared/errors.js';
import type { MemberPermissions } from '../../discord/gateway.js';
import { resolveRole } from '../permissions/roles.js';
import {
  DiscordAuthError,
  DiscordUnavailableError,
  type DiscordApi,
  type DiscordMember,
  type DiscordTokens,
} from '../discord/discord-api.js';
import type {
  Identity,
  SessionRecord,
  SessionRepo,
  SettingsRepo,
  UserRecord,
  UserRepo,
} from './auth.types.js';
import { sanitizeRedirect } from './redirect.js';

const ABSOLUTE_SESSION_DAYS = 30;
const MEMBER_CACHE_MS = 60_000;
const DAY_MS = 86_400_000;

export interface AuthServiceDeps {
  env: Env;
  discord: DiscordApi;
  users: UserRepo;
  sessions: SessionRepo;
  settings: SettingsRepo;
  /** Permissões do membro no Discord (via bot). Sem ele, só valem os cargos configurados. */
  /** Chamado quando sessões são encerradas, para derrubar os sockets delas. */
  onSessionRevoked?: (target: { sessionId?: string; userId?: string }) => void;
  guildPermissions?: { getMemberPermissions(userId: string): Promise<MemberPermissions> };
  now?: () => Date;
}

export interface LoginMeta {
  ip: string | null;
  userAgent: string | null;
}

const discordUnavailable = () =>
  new AppError('DISCORD_UNAVAILABLE', 502, 'O Discord está indisponível. Tente novamente.');

type SessionTokens = Pick<
  SessionRecord,
  'discordAccessToken' | 'discordRefreshToken' | 'discordExpiresAt'
>;

const pickTokens = (s: SessionTokens): SessionTokens => ({
  discordAccessToken: s.discordAccessToken,
  discordRefreshToken: s.discordRefreshToken,
  discordExpiresAt: s.discordExpiresAt,
});

export class AuthService {
  private readonly memberCache = new Map<string, { until: number; member: DiscordMember }>();
  /** Renovações do token do Discord em andamento, por sessão (ver `accessToken`). */
  private readonly refreshing = new Map<string, Promise<SessionTokens>>();
  private readonly now: () => Date;

  constructor(private readonly deps: AuthServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Duração deslizante da sessão, em ms. */
  get sessionTtlMs(): number {
    return this.deps.env.SESSION_TTL_DAYS * DAY_MS;
  }

  // ---------- Login ----------

  /** Gera `state` e o valor do cookie assinado que o guarda junto do redirect. */
  startLogin(redirect: string | undefined): { url: string; stateCookie: string } {
    const state = randomToken(24);
    const payload = Buffer.from(
      JSON.stringify({ s: state, r: sanitizeRedirect(redirect) }),
    ).toString('base64url');
    return {
      url: this.deps.discord.buildAuthorizeUrl(state),
      stateCookie: sign(payload, this.deps.env.COOKIE_SECRET),
    };
  }

  async completeLogin(input: {
    code: string;
    state: string;
    stateCookie: string | undefined;
    meta: LoginMeta;
  }): Promise<{ sessionId: string; redirect: string }> {
    const saved = this.readStateCookie(input.stateCookie);
    if (!saved || saved.s !== input.state) {
      throw new AppError('INVALID_STATE', 400, 'Sessão de login inválida. Tente entrar de novo.');
    }

    let tokens: DiscordTokens;
    let member: DiscordMember | null;
    try {
      tokens = await this.deps.discord.exchangeCode(input.code);
      member = await this.deps.discord.fetchGuildMember(tokens.accessToken);
    } catch (err) {
      throw this.mapDiscordError(err, 'DISCORD_OAUTH_FAILED');
    }

    if (!member) {
      // Colaborador de fora do servidor adicionado no painel: entra, mas só com o acesso do painel.
      member = await this.outsiderMember(tokens.accessToken);
    }
    if (!member) {
      throw new AppError('NOT_IN_GUILD', 403, 'Você precisa estar no servidor Acelera DEV.');
    }

    // O e-mail só vem da conta do próprio usuário; se falhar, o login segue sem ele.
    const me = await this.deps.discord.fetchMe(tokens.accessToken).catch(() => null);
    const user = await this.deps.users.upsertOnLogin({
      id: member.user.id,
      email: me?.email ?? null,
      username: member.user.username,
      globalName: member.user.global_name,
      avatarHash: member.user.avatar,
    });
    if (user.blocked) {
      throw new AppError('ACCOUNT_BLOCKED', 403, 'Sua conta está bloqueada.');
    }

    // Sempre uma sessão nova: evita session fixation.
    const rawId = randomToken(32);
    const now = this.now();
    await this.deps.sessions.create({
      id: sha256(rawId),
      userId: user.id,
      discordAccessToken: encrypt(tokens.accessToken, this.deps.env.encryptionKey),
      discordRefreshToken: encrypt(tokens.refreshToken, this.deps.env.encryptionKey),
      discordExpiresAt: new Date(now.getTime() + tokens.expiresIn * 1000),
      ip: input.meta.ip,
      userAgent: input.meta.userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(now.getTime() + this.sessionTtlMs),
      absoluteExpiresAt: new Date(now.getTime() + ABSOLUTE_SESSION_DAYS * DAY_MS),
    });
    this.memberCache.set(user.id, { until: now.getTime() + MEMBER_CACHE_MS, member });

    return { sessionId: rawId, redirect: saved.r };
  }

  private readStateCookie(value: string | undefined): { s: string; r: string } | null {
    if (!value) return null;
    const payload = unsign(value, this.deps.env.COOKIE_SECRET);
    if (!payload) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        s?: unknown;
        r?: unknown;
      };
      if (typeof parsed.s !== 'string' || typeof parsed.r !== 'string') return null;
      return { s: parsed.s, r: sanitizeRedirect(parsed.r) };
    } catch {
      return null;
    }
  }

  // ---------- Sessão ----------

  /** Carrega a sessão a partir do id do cookie. `null` se inexistente ou expirada. */
  async loadSession(rawId: string): Promise<SessionRecord | null> {
    const session = await this.deps.sessions.findById(sha256(rawId));
    if (!session) return null;
    const now = this.now().getTime();
    if (session.expiresAt.getTime() <= now || session.absoluteExpiresAt.getTime() <= now) {
      await this.deps.sessions.delete(session.id);
      return null;
    }
    return session;
  }

  /**
   * Renova a janela deslizante (no máximo 1x por hora). Devolve a nova expiração
   * quando renovou, para o middleware reenviar o cookie.
   */
  async touch(session: SessionRecord): Promise<Date | null> {
    const now = this.now().getTime();
    const wanted = Math.min(now + this.sessionTtlMs, session.absoluteExpiresAt.getTime());
    if (wanted - session.expiresAt.getTime() < 3_600_000) return null;
    const expiresAt = new Date(wanted);
    await this.deps.sessions.updateExpiry(session.id, expiresAt);
    session.expiresAt = expiresAt;
    return expiresAt;
  }

  async logout(session: SessionRecord): Promise<void> {
    await this.deps.sessions.delete(session.id);
    this.memberCache.delete(session.userId);
    this.deps.onSessionRevoked?.({ sessionId: session.id });
  }

  /** Revoga todas as sessões de um usuário (ex.: bloqueio). */
  async revokeUser(userId: string): Promise<void> {
    await this.deps.sessions.deleteByUser(userId);
    this.memberCache.delete(userId);
    this.deps.onSessionRevoked?.({ userId });
  }

  // ---------- Identidade e papel ----------

  /**
   * Usuário + papel atual. O membro é consultado no Discord com o token do próprio
   * usuário e fica em cache por 60 s; assim remover um cargo tem efeito em até 1 min.
   */
  async getIdentity(session: SessionRecord): Promise<Identity> {
    const user = await this.deps.users.findById(session.userId);
    if (!user) {
      await this.deps.sessions.delete(session.id);
      throw unauthenticated();
    }
    if (user.blocked) {
      await this.revokeUser(user.id);
      throw new AppError('ACCOUNT_BLOCKED', 403, 'Sua conta está bloqueada.');
    }

    const member = await this.getMember(session);
    const profile = await this.syncProfile(user, member);
    const config = await this.deps.settings.getRoleConfig(this.deps.env.DISCORD_GUILD_ID);
    const perms = await this.deps.guildPermissions?.getMemberPermissions(user.id).catch(() => null);
    const role = resolveRole({
      userId: user.id,
      memberRoleIds: member.roles,
      config,
      bootstrapAdminIds: this.deps.env.bootstrapAdminIds,
      fixedAdminRoleIds: this.deps.env.adminRoleIds,
      hasDiscordAdminPermission: Boolean(perms && (perms.isOwner || perms.isAdmin)),
      hasDiscordModPermission: Boolean(perms?.isMod),
    });

    return {
      user,
      role,
      roleIds: member.roles,
      displayName: member.nick ?? profile.globalName ?? profile.username,
      avatarUrl: avatarUrl(profile),
    };
  }

  /**
   * Foto e nomes acompanham o Discord: o membro já é consultado a cada minuto (cache), então se a
   * pessoa trocou a foto ou o nome, grava o novo. Sem isso o link antigo da foto morre e aparece
   * imagem quebrada até o próximo login. Falhar ao gravar não impede a pessoa de usar o Screen.
   */
  private async syncProfile(user: UserRecord, member: DiscordMember): Promise<UserRecord> {
    const fresh = {
      username: member.user.username,
      globalName: member.user.global_name,
      avatarHash: member.user.avatar,
    };
    if (
      fresh.username === user.username &&
      fresh.globalName === user.globalName &&
      fresh.avatarHash === user.avatarHash
    ) {
      return user;
    }
    // Sem gravar, a resposta já sai com a foto nova; tenta de novo no próximo minuto.
    await this.deps.users.updateProfile(user.id, fresh).catch(() => undefined);
    return { ...user, ...fresh };
  }

  /**
   * Quem NÃO está no servidor só entra se foi adicionado ao painel (ver `panelUsers`).
   * Devolve um "membro" sem cargos; o papel vem exclusivamente da lista do painel.
   */
  private async outsiderMember(accessToken: string): Promise<DiscordMember | null> {
    const me = await this.deps.discord.fetchMe(accessToken).catch((err: unknown) => {
      if (err instanceof DiscordAuthError) return null;
      throw err;
    });
    if (!me) return null;
    const config = await this.deps.settings.getRoleConfig(this.deps.env.DISCORD_GUILD_ID);
    const listed =
      (config.adminUserIds ?? []).includes(me.id) || (config.modUserIds ?? []).includes(me.id);
    return listed ? { roles: [], nick: null, user: me } : null;
  }

  private async getMember(session: SessionRecord): Promise<DiscordMember> {
    const now = this.now().getTime();
    const cached = this.memberCache.get(session.userId);
    if (cached && cached.until > now) return cached.member;

    try {
      const accessToken = await this.accessToken(session);
      const member = await this.deps.discord.fetchGuildMember(accessToken);
      const resolved = member ?? (await this.outsiderMember(accessToken));
      if (!resolved) {
        // Saiu do servidor: perde o acesso.
        await this.revokeUser(session.userId);
        throw new AppError('NOT_IN_GUILD', 403, 'Você precisa estar no servidor Acelera DEV.');
      }
      this.memberCache.set(session.userId, { until: now + MEMBER_CACHE_MS, member: resolved });
      return resolved;
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof DiscordAuthError) {
        await this.logout(session);
        throw unauthenticated();
      }
      throw this.mapDiscordError(err, 'DISCORD_UNAVAILABLE');
    }
  }

  /** Access token válido, renovando com o refresh token se estiver perto de expirar. */
  private async accessToken(session: SessionRecord): Promise<string> {
    const key = this.deps.env.encryptionKey;
    if (this.tokenFresh(session)) return decrypt(session.discordAccessToken, key);

    // Uma renovação por sessão de cada vez: o Discord troca o refresh token a cada uso, então
    // duas requisições em paralelo (o site faz Promise.all) renovando com o mesmo token davam
    // 400 na segunda e derrubavam a sessão. Quem chega depois espera a renovação em andamento.
    let pending = this.refreshing.get(session.id);
    if (!pending) {
      pending = this.refreshTokens(session).finally(() => this.refreshing.delete(session.id));
      this.refreshing.set(session.id, pending);
    }
    const tokens = await pending;
    Object.assign(session, tokens);
    return decrypt(tokens.discordAccessToken, key);
  }

  private tokenFresh(session: Pick<SessionRecord, 'discordExpiresAt'>): boolean {
    return session.discordExpiresAt.getTime() - 60_000 > this.now().getTime();
  }

  private async refreshTokens(session: SessionRecord): Promise<SessionTokens> {
    const key = this.deps.env.encryptionKey;
    // Esta cópia da sessão pode ter sido lida antes de outra requisição renovar: confere o banco
    // para não gastar de novo um refresh token que o Discord já trocou.
    const stored = await this.deps.sessions.findById(session.id);
    if (stored && this.tokenFresh(stored)) return pickTokens(stored);

    const current = stored ?? session;
    const tokens = await this.deps.discord.refresh(decrypt(current.discordRefreshToken, key));
    const update: SessionTokens = {
      discordAccessToken: encrypt(tokens.accessToken, key),
      discordRefreshToken: encrypt(tokens.refreshToken, key),
      discordExpiresAt: new Date(this.now().getTime() + tokens.expiresIn * 1000),
    };
    await this.deps.sessions.updateTokens(session.id, update);
    return update;
  }

  private mapDiscordError(err: unknown, authFailedCode: string): AppError {
    if (err instanceof DiscordAuthError) {
      return new AppError(authFailedCode, 502, 'Não foi possível entrar com o Discord.');
    }
    if (err instanceof DiscordUnavailableError) return discordUnavailable();
    throw err;
  }
}

export function avatarUrl(user: Pick<UserRecord, 'id' | 'avatarHash'>): string | null {
  return user.avatarHash
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatarHash}.png`
    : null;
}
