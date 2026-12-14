import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShutdown, SHUTDOWN_TIMEOUT_MS } from '../../src/shared/shutdown.js';

const setup = (close: () => Promise<void>) => {
  const exit = vi.fn();
  const logger = { info: vi.fn(), error: vi.fn() };
  return { exit, logger, shutdown: createShutdown({ close, logger, exit }) };
};

afterEach(() => vi.useRealTimers());

describe('encerramento (SIGTERM/SIGINT)', () => {
  it('fecha tudo e sai com 0', async () => {
    const close = vi.fn(async () => undefined);
    const { exit, shutdown } = setup(close);
    await shutdown('SIGTERM');
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('fechamento travado: sai à força com 1 depois do prazo, com log', async () => {
    vi.useFakeTimers();
    const { exit, logger, shutdown } = setup(() => new Promise<void>(() => undefined));
    void shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(SHUTDOWN_TIMEOUT_MS - 1);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith(
      { timeoutMs: SHUTDOWN_TIMEOUT_MS },
      'encerramento travou: saindo à força',
    );
  });

  it('falha ao fechar: sai com 1 (sem promessa rejeitada solta)', async () => {
    const { exit, logger, shutdown } = setup(async () => {
      throw new Error('mongo');
    });
    await shutdown('SIGINT');
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalled();
  });

  it('segundo sinal não recomeça o encerramento', async () => {
    const close = vi.fn(async () => undefined);
    const { shutdown } = setup(close);
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
