import { ConnectionError } from 'livekit-client';
import { describe, expect, it } from 'vitest';
import { connectErrorLabel, describeConnectError } from './connectError';

describe('describeConnectError (falha do lk.connect)', () => {
  it('token recusado: a entrada expirou', () => {
    expect(describeConnectError(ConnectionError.notAllowed('unauthorized', 401))).toEqual({
      code: 'LIVEKIT_TOKEN_REJECTED',
      message: 'Sua entrada expirou, tente de novo.',
    });
  });

  it.each([
    ['servidor inacessível', ConnectionError.serverUnreachable('x')],
    ['WebSocket barrado', ConnectionError.websocket('x', 0)],
    ['tempo esgotado', ConnectionError.timeout('x')],
  ])('%s: aponta a rede/VPN', (_, err) => {
    expect(describeConnectError(err)).toMatchObject({
      code: 'LIVEKIT_UNREACHABLE',
      message: expect.stringMatching(/rede pode estar bloqueando o vídeo/),
    });
  });

  it('cancelado: avisa e deixa tentar de novo', () => {
    expect(describeConnectError(ConnectionError.cancelled('x'))).toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });
  });

  it('outros erros: mensagem genérica', () => {
    expect(describeConnectError(new Error('ICE failed'))).toEqual({
      code: 'CONNECTION_FAILED',
      message: 'Não foi possível conectar à sala de vídeo.',
    });
    expect(describeConnectError(ConnectionError.internal('x'))).toMatchObject({
      code: 'CONNECTION_FAILED',
    });
  });

  it('o rótulo do log traz o nome do motivo', () => {
    expect(connectErrorLabel(ConnectionError.notAllowed('x', 401))).toBe('NotAllowed');
    expect(connectErrorLabel(new Error('ICE failed'))).toBe('ICE failed');
  });
});
