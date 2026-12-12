import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from '../features/auth/AuthProvider';
import { resolveLandingUrl } from '../shared/lib/config';
import { apiError, mockMe } from '../test/helpers';

/**
 * VITE_LANDING_URL apontando para o próprio app (o caso do build de produção que entrou em loop
 * de reload): vale como vazio e a LP sai do app, em /sobre. De outra origem, continua indo pra lá.
 */
const env = vi.hoisted(() => ({ landing: '' }));

vi.mock('../shared/lib/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('../shared/lib/config')>();
  return {
    ...real,
    get LANDING_URL() {
      return env.landing;
    },
  };
});

// A LP de verdade (a TV) é pesada para o jsdom; aqui só importa saber se ela apareceu.
vi.mock('../features/landing/LandingPage', () => ({ LandingPage: () => <p>LP do Screen</p> }));

function open(path: string) {
  mockMe(apiError(401, 'UNAUTHENTICATED'));
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  env.landing = '';
});

describe('resolveLandingUrl', () => {
  const origin = 'https://screen.exemplo.com';

  it('vazio continua vazio', () => {
    expect(resolveLandingUrl(undefined, origin)).toBe('');
    expect(resolveLandingUrl('', origin)).toBe('');
    expect(resolveLandingUrl('   ', origin)).toBe('');
  });

  it('mesma origem do app vira vazio (a LP é o próprio app)', () => {
    expect(resolveLandingUrl('https://screen.exemplo.com/', origin)).toBe('');
    expect(resolveLandingUrl('https://screen.exemplo.com', origin)).toBe('');
    expect(resolveLandingUrl('https://screen.exemplo.com/sobre', origin)).toBe('');
    expect(resolveLandingUrl('/', origin)).toBe('');
  });

  it('outra origem é mantida (sem a barra final)', () => {
    expect(resolveLandingUrl('https://lp.exemplo.com/', origin)).toBe('https://lp.exemplo.com');
    expect(resolveLandingUrl('http://screen.exemplo.com/', origin)).toBe(
      'http://screen.exemplo.com',
    );
  });

  it('sem origem (fora do navegador) só normaliza', () => {
    expect(resolveLandingUrl('https://lp.exemplo.com/', undefined)).toBe('https://lp.exemplo.com');
  });
});

describe('LP com VITE_LANDING_URL igual ao endereço do app', () => {
  it('/sobre mostra a LP de dentro do app', async () => {
    env.landing = `${window.location.origin}/`;
    open('/sobre');
    expect(await screen.findByText('LP do Screen')).toBeInTheDocument();
  });

  it('deslogado no "/" vai para /sobre, sem recarregar a página', async () => {
    env.landing = `${window.location.origin}/`;
    open('/');
    expect(await screen.findByText('LP do Screen')).toBeInTheDocument();
  });
});

describe('LP em outra origem', () => {
  it('/sobre continua levando para a LP separada', async () => {
    env.landing = 'https://lp.exemplo.com';
    open('/sobre');
    expect(await screen.findByRole('status', { name: /carregando/i })).toBeInTheDocument();
    expect(screen.queryByText('LP do Screen')).not.toBeInTheDocument();
  });
});
