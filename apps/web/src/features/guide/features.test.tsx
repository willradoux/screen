import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeaturesPage } from './FeaturesPage';
import { apiError, makeUser, mockMe, renderWithApp } from '../../test/helpers';

const setup = () =>
  render(
    <MemoryRouter>
      <FeaturesPage />
    </MemoryRouter>,
  );

describe('FeaturesPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('abre na aba "O que tem", sem exigir login, com os recursos principais', () => {
    setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Transmita tela/);
    expect(screen.getAllByTestId('feature').length).toBeGreaterThanOrEqual(10);
    for (const t of ['Pedir a palavra', 'Economia de recursos']) {
      expect(screen.getByRole('heading', { name: t })).toBeInTheDocument();
    }
    expect(screen.getByRole('tab', { name: 'O que tem' })).toHaveAttribute('aria-selected', 'true');
  });

  it('troca para o tutorial dos membros e dos admins', async () => {
    setup();
    await userEvent.click(screen.getByRole('tab', { name: 'Tutorial para membros' }));
    const members = screen.getByRole('region', { name: 'Tutorial para membros' });
    expect(within(members).getAllByTestId('step').length).toBeGreaterThan(5);
    expect(within(members).getByText(/Compartilhar tela: só no computador/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Tutorial para admins' }));
    const admins = screen.getByRole('region', { name: 'Tutorial para admins' });
    expect(within(admins).getByText(/Moderar uma reunião/)).toBeInTheDocument();
    expect(within(admins).queryByText(/Gravar uma reunião/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('feature')).not.toBeInTheDocument();
  });

  it('tem botão para entrar e o seletor de tema', () => {
    setup();
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/dashboard');
    expect(screen.getByRole('button', { name: /tema/i })).toBeInTheDocument();
  });

  it('deslogado (dentro do app): continua "Entrar"', async () => {
    mockMe(apiError(401, 'UNAUTHENTICATED'));
    renderWithApp(<FeaturesPage />, { route: '/features' });
    expect(await screen.findByRole('link', { name: 'Entrar' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });

  it('logado: o "Entrar" vira "Voltar para as salas"', async () => {
    mockMe(makeUser());
    renderWithApp(<FeaturesPage />, { route: '/features' });
    expect(await screen.findByRole('link', { name: 'Voltar para as salas' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(screen.queryByRole('link', { name: 'Entrar' })).not.toBeInTheDocument();
  });
});
