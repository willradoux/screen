import type { Options } from 'express-rate-limit';
import { AppError } from './errors.js';

/**
 * Resposta de quem passou do limite de requisições. Sem isto o express-rate-limit responde 429 em
 * texto puro e o site mostra "Algo deu errado."; assim sai no formato de erro padrão (com
 * `code`, dica e `requestId`). O `Retry-After` já vem definido pelo próprio limitador.
 */
export const rateLimitHandler: Options['handler'] = (_req, _res, next) => {
  next(
    new AppError('RATE_LIMITED', 429, 'Muitas tentativas. Espere alguns segundos e tente de novo.'),
  );
};
