import { recordingsRoutes } from './modules/recordings/recordings.routes.js';
import type { RecordingService } from './modules/recordings/recordings.js';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { stdSerializers } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Env } from './config/env.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { readCookie, SESSION_COOKIE, sessionLoader } from './modules/auth/auth.middleware.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { docsRoutes } from './modules/docs/docs.routes.js';
import { meetingsRoutes, type MeetingsApi } from './modules/meetings/meetings.routes.js';
import { publicRoutes } from './modules/public/public.routes.js';
import type { PublicNowService } from './modules/public/public-now.service.js';
import { moderationRoutes, type ModerationApi } from './modules/moderation/moderation.routes.js';
import { roomsRoutes, WEBHOOK_PATH, type RoomsApi } from './modules/rooms/rooms.routes.js';
import { adminRoutes, type AdminApi } from './modules/settings/settings.routes.js';
import { httpMetrics, mountPoint } from './observability/metrics.js';
import { healthRoutes, type ReadinessChecks } from './modules/health/health.routes.js';
import { errorHandler } from './shared/error-handler.js';
import { sha256 } from './shared/crypto.js';
import { AppError } from './shared/errors.js';
import { originCheck } from './shared/origin-check.js';
import { rateLimitHandler } from './shared/rate-limit.js';
import type { Logger } from './shared/logger.js';

const REQUEST_ID = /^[\w.-]{1,64}$/;

export interface AppDeps {
  /** Verificações usadas por GET /ready (ex.: { mongo: pingDb }). */
  readiness?: ReadinessChecks;
  /** Serviço de autenticação. Sem ele, as rotas /auth/* não são montadas. */
  auth?: AuthService;
  /** Salas, entrada e webhook do LiveKit. Exige `auth`. */
  rooms?: RoomsApi;
  /** Mutar, expulsar, banir, palestrantes e edição de sala. Exige `auth`. */
  moderation?: ModerationApi;
  /** Configurações da guilda e auditoria (ADMIN). Exige `auth`. */
  admin?: AdminApi;
  /** Reuniões: criar, agendar, editar, abrir, cancelar e relatório. Exige `auth`. */
  meetings?: MeetingsApi;
  /** Gravação de reuniões (ADMIN). Exige `auth`. */
  recordings?: { recordings: RecordingService; now?: () => Date };
  /** Números ao vivo para a tela de login e a LP (público, sem login). */
  publicNow?: PublicNowService;
  /** Páginas do modo dev (Discord de mentira). Só existe com DEV_FAKE_DISCORD=true. */
  dev?: express.Router;
}

export function createApp(env: Env, logger: Logger, deps: AppDeps = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        // O id vem do cliente (ou de um proxy): só vale se tiver cara de id, senão geramos outro.
        const given = req.headers['x-request-id'];
        const id =
          typeof given === 'string' && REQUEST_ID.test(given) ? given : randomUUID().slice(0, 8);
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers: {
        // Nunca registra a query: no retorno do Discord ela traz o `code` do OAuth.
        req: (req) => {
          const out: Record<string, unknown> = { ...stdSerializers.req(req) };
          if (typeof out.url === 'string') out.url = out.url.split('?')[0];
          // `query` repete a query string já separada, inclusive o `code` do OAuth.
          delete out.query;
          delete out.params;
          return out;
        },
      },
    }),
  );
  app.use(httpMetrics());
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    }),
  );
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    }),
  );
  // inflate:false recusa corpos comprimidos (gzip, br...): ninguém precisa enviar assim e o decodificador
  // Brotli do Node teve RCE (CVE-2026-111497, Node2Shell). Defesa extra além de usar Node corrigido.
  app.use(express.json({ limit: '100kb', inflate: false }));
  // O webhook do LiveKit fica de fora: ele chama a cada evento de sala e se autentica por assinatura.
  const isWebhook = (req: express.Request) => req.path === `/api/v1${WEBHOOK_PATH}`;
  // Teto por IP, mais folgado que o por sessão abaixo: o limite por sessão usa o cookie bruto como
  // chave e daria para fugir dele trocando o cookie a cada requisição. Este segura isso sem apertar
  // quem divide o IP (CGNAT, rede de empresa/escola).
  app.use(
    rateLimit({
      windowMs: 60_000,
      // Modo dev (nunca em produção): os testes de ponta a ponta fazem várias pessoas e salas por minuto.
      limit: env.devFakeDiscord ? 5000 : 600,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: isWebhook,
      keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
      handler: rateLimitHandler,
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: env.devFakeDiscord ? 5000 : 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: isWebhook,
      // Conta por sessão quando há cookie de sessão: várias pessoas atrás do mesmo IP (CGNAT,
      // rede de empresa/escola) não dividem o limite. A sessão só é carregada mais adiante, então
      // a chave é o cookie bruto (com hash, para não guardar o valor). Sem cookie, vale o IP.
      keyGenerator: (req) => {
        const sid = readCookie(req.headers.cookie, SESSION_COOKIE);
        return sid ? `sid:${sha256(sid)}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
      },
      handler: rateLimitHandler,
    }),
  );

  // Modo dev: páginas do Discord de mentira (fora da checagem de origem: abrem direto na API).
  if (deps.dev) app.use('/api/v1/dev', deps.dev);

  const api = express.Router();
  api.use(mountPoint);
  // O webhook é servidor-a-servidor: não tem Origin e é validado pela assinatura.
  api.use(originCheck(env.corsOrigins, [WEBHOOK_PATH]));
  if (deps.auth) api.use(sessionLoader(deps.auth, env));
  api.use(healthRoutes(deps.readiness ?? {}));
  api.use(docsRoutes(env.PUBLIC_API_URL));
  if (deps.publicNow) api.use(publicRoutes(deps.publicNow));
  if (deps.auth) api.use(authRoutes(deps.auth, env));
  if (deps.auth && deps.rooms) api.use(roomsRoutes(deps.rooms, deps.auth));
  if (deps.auth && deps.moderation) api.use(moderationRoutes(deps.moderation, deps.auth));
  if (deps.auth && deps.admin) api.use(adminRoutes(deps.admin, deps.auth));
  if (deps.auth && deps.meetings) api.use(meetingsRoutes(deps.meetings, deps.auth));
  if (deps.auth && deps.recordings) api.use(recordingsRoutes(deps.recordings, deps.auth));
  app.use('/api/v1', api);

  app.use((_req, _res, next) => next(new AppError('ROUTE_NOT_FOUND', 404, 'Rota não encontrada.')));
  app.use(errorHandler);

  return app;
}
