import { Router } from 'express';
import { PUBLIC_NOW_TTL_MS, type PublicNowService } from './public-now.service.js';

/** Rotas públicas (sem login). Só números agregados: nada que identifique alguém. */
export function publicRoutes(now: PublicNowService): Router {
  const router = Router();

  // Quantas pessoas estão na voz e quantas lives estão abertas agora (tela de login e LP).
  router.get('/public/now', async (_req, res) => {
    res.setHeader('Cache-Control', `public, max-age=${PUBLIC_NOW_TTL_MS / 1000}`);
    res.json({ data: await now.get() });
  });

  return router;
}
