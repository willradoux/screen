import type { Logger } from './logger.js';

/** Quanto o encerramento pode levar antes de ser forçado. */
export const SHUTDOWN_TIMEOUT_MS = 10_000;

export interface ShutdownDeps {
  /** Fecha tudo (sockets, bot, HTTP, banco), na ordem certa. */
  close: () => Promise<void>;
  logger: Pick<Logger, 'info' | 'error'>;
  /** `process.exit` (trocado nos testes). */
  exit: (code: number) => void;
  timeoutMs?: number;
}

/**
 * Devolve o tratador de SIGINT/SIGTERM. Fecha tudo e sai com 0; se o fechamento travar (uma
 * conexão que não fecha, o Discord sem responder) por mais de `timeoutMs`, ou falhar, sai com 1
 * em vez de ficar pendurado até o orquestrador matar o processo. Um segundo sinal não recomeça.
 */
export function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  let started = false;
  return async (signal) => {
    if (started) return;
    started = true;
    const timeoutMs = deps.timeoutMs ?? SHUTDOWN_TIMEOUT_MS;
    deps.logger.info(`${signal} recebido, encerrando`);

    const timer = setTimeout(() => {
      deps.logger.error({ timeoutMs }, 'encerramento travou: saindo à força');
      deps.exit(1);
    }, timeoutMs);
    // O relógio não segura o processo vivo sozinho.
    timer.unref();

    try {
      await deps.close();
      clearTimeout(timer);
      deps.exit(0);
    } catch (err) {
      clearTimeout(timer);
      deps.logger.error({ err }, 'falha ao encerrar');
      deps.exit(1);
    }
  };
}
