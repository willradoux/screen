import { ConnectionError, ConnectionErrorReason } from 'livekit-client';

/** O que mostrar quando a conexão com a sala de vídeo (LiveKit) falha ao entrar. */
export interface ConnectFailure {
  code: string;
  message: string;
}

const GENERIC: ConnectFailure = {
  code: 'CONNECTION_FAILED',
  message: 'Não foi possível conectar à sala de vídeo.',
};

/**
 * Traduz o erro do `lk.connect` numa mensagem que diz o que fazer:
 * - token recusado (401/403, expirou entre o join e a conexão): entrar de novo resolve;
 * - servidor inacessível, WebSocket barrado ou tempo esgotado: quase sempre rede/VPN/firewall;
 * - cancelado: a própria página desistiu (saiu ou clicou de novo).
 */
export function describeConnectError(err: unknown): ConnectFailure {
  const reason = connectErrorReason(err);
  switch (reason) {
    case ConnectionErrorReason.NotAllowed:
      return { code: 'LIVEKIT_TOKEN_REJECTED', message: 'Sua entrada expirou, tente de novo.' };
    case ConnectionErrorReason.ServerUnreachable:
    case ConnectionErrorReason.WebSocket:
    case ConnectionErrorReason.Timeout:
      return {
        code: 'LIVEKIT_UNREACHABLE',
        message: 'Sua rede pode estar bloqueando o vídeo; tente outra rede ou desligue a VPN.',
      };
    case ConnectionErrorReason.Cancelled:
      return {
        code: 'CONNECTION_CANCELLED',
        message: 'A conexão com a sala de vídeo foi cancelada. Tente de novo.',
      };
    default:
      return GENERIC;
  }
}

/** O `reason` de um `ConnectionError` do LiveKit (ou undefined, se for outro erro). */
export function connectErrorReason(err: unknown): ConnectionErrorReason | undefined {
  if (err instanceof ConnectionError) return err.reason;
  // Outra cópia da biblioteca no bundle: confere pelo formato.
  if (!(err instanceof Error) || err.name !== 'ConnectionError') return undefined;
  const { reason } = err as Error & { reason?: unknown };
  return typeof reason === 'number' ? (reason as ConnectionErrorReason) : undefined;
}

/** Nome legível do motivo, para o log de diagnóstico. */
export function connectErrorLabel(err: unknown): string {
  const reason = connectErrorReason(err);
  if (reason === undefined) return err instanceof Error ? err.message : String(err);
  return ConnectionErrorReason[reason] ?? String(reason);
}
