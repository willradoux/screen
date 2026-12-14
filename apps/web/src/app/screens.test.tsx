import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TrackPublication } from 'livekit-client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../features/auth/AuthProvider';
import { api } from '../shared/lib/api';
import { RecordingsPage } from '../features/admin/RecordingsPage';
import { AdminHomePage } from '../features/admin/AdminHomePage';
import { LoginPage } from '../features/auth/LoginPage';
import { PreferencesPage } from '../features/preferences/PreferencesPage';
import { Stage } from '../features/call/Stage';
import type { Tile } from '../features/call/useParticipants';
import type { Recording } from '../shared/lib/types';
import { makeMeeting, makeRoom, makeUser, mockMe, renderWithApp } from '../test/helpers';
import { CallsSection } from '../features/rooms/CallsSection';
import { Layout } from './Layout';
import { Loader } from '../shared/ui/Loader';
import { RoomCard } from '../features/rooms/RoomCard';
import { ScreenLogo } from '../shared/ui/ScreenLogo';
import { ThemeToggle } from '../shared/ui/ThemeToggle';

/*
 * Testes das peças da v3 (estética nova): cada componente sozinho, pelo que a pessoa vê e
 * faz (papéis e nomes acessíveis), sem depender de estilo.
 */

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.mode;
  delete document.documentElement.dataset.motion;
});

describe('ScreenLogo e Loader (bichinho)', () => {
  it('o logo é decorativo sem título e uma imagem com nome quando tem título', () => {
    const { container, rerender } = render(<ScreenLogo />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    rerender(<ScreenLogo title="Screen" />);
    expect(screen.getByRole('img', { name: 'Screen' })).toBeInTheDocument();
  });

  it('o carregamento anuncia o que acontece e mostra a explicação', () => {
    render(<Loader label="Verificando seu acesso">Conferindo se você pode entrar.</Loader>);
    expect(screen.getByRole('status', { name: 'Verificando seu acesso' })).toBeInTheDocument();
    expect(screen.getByText('Verificando seu acesso…')).toBeInTheDocument();
    expect(screen.getByText('Conferindo se você pode entrar.')).toBeInTheDocument();
  });
});

describe('RoomCard (card de sala)', () => {
  const inRoutes = (ui: React.ReactElement) =>
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={ui} />
          <Route path="/call/:id" element={<p>dentro da sala</p>} />
        </Routes>
      </MemoryRouter>,
    );

  it('sala aberta: botão de entrar com o nome da sala como descrição', () => {
    inRoutes(<RoomCard room={makeRoom({ title: 'Live - Codando' })} />);
    const enter = screen.getByRole('link', { name: 'Entrar' });
    expect(enter).toHaveAttribute('href', `/call/${makeRoom().id}`);
    expect(enter).toHaveAccessibleDescription('Live - Codando');
    // Quem assiste no Screen; longe de lotar, sem o limite.
    expect(screen.getByText(/Live · 2 assistindo/)).toBeInTheDocument();
    expect(screen.queryByText(/2\/25/)).not.toBeInTheDocument();
  });

  it('sala perto de lotar (≥ 80%): mostra o limite junto de quem assiste', () => {
    inRoutes(<RoomCard room={makeRoom({ participantCount: 20, maxParticipants: 25 })} />);
    expect(screen.getByText(/Live · 20\/25 assistindo/)).toBeInTheDocument();
  });

  it('reunião agendada: "Ver sala" e quando começa', () => {
    inRoutes(<RoomCard room={makeMeeting()} />);
    expect(screen.getByRole('link', { name: 'Ver sala' })).toBeInTheDocument();
    expect(screen.getByText(/Começa em/)).toBeInTheDocument();
  });

  it('live com gente na voz do Discord: quantos na capa e quem embaixo do nome', () => {
    const members = ['Vinicius', 'Bárbara', 'Jacob', 'Lucas'].map((n, i) => ({
      userId: String(i),
      displayName: n,
      avatarUrl: null,
    }));
    inRoutes(<RoomCard room={makeRoom()} members={members} />);
    expect(screen.getByText('4 na voz')).toBeInTheDocument();
    expect(screen.getByText('Na voz: Vinicius, Bárbara e mais 2')).toBeInTheDocument();
  });

  it('voz com mais gente que os avatares recebidos: capa e "mais N" contam pelo total real', () => {
    const members = ['Ana', 'Caio', 'Duda'].map((n, i) => ({
      userId: String(i),
      displayName: n,
      avatarUrl: null,
    }));
    inRoutes(<RoomCard room={makeRoom()} members={members} memberCount={45} />);
    expect(screen.getByText('45 na voz')).toBeInTheDocument();
    expect(screen.getByText('Na voz: Ana, Caio e mais 43')).toBeInTheDocument();
  });

  it('live em espera: o selo da capa diz "Em espera"', () => {
    inRoutes(<RoomCard room={makeRoom({ mediaState: 'IDLE' })} />);
    expect(screen.getByText('Em espera')).toBeInTheDocument();
    expect(screen.queryByText('Ao vivo')).not.toBeInTheDocument();
  });

  it('clicar em qualquer parte do card entra na sala', async () => {
    inRoutes(<RoomCard room={makeRoom()} />);
    await userEvent.click(screen.getByRole('heading', { name: 'Live - Live 1' }));
    expect(screen.getByText('dentro da sala')).toBeInTheDocument();
  });
});

describe('CallsSection (calls do Discord)', () => {
  const call = (over: object = {}) => ({
    id: 'c1',
    name: 'Live 1',
    roomId: 'R1',
    mediaState: 'ACTIVE' as const,
    roomParticipants: 2,
    members: [{ userId: 'a', displayName: 'Ana', avatarUrl: null }],
    ...over,
  });

  it('não repete a call cuja sala já aparece na página', () => {
    const { container } = render(
      <MemoryRouter>
        <CallsSection calls={[call()]} shownRoomIds={['R1']} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('call sem sala ainda: avisa que a sala abre em instantes', () => {
    render(
      <MemoryRouter>
        <CallsSection calls={[call({ roomId: null })]} shownRoomIds={['R1']} />
      </MemoryRouter>,
    );
    expect(screen.getByText('A sala abre em instantes.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Calls agora/ })).toBeInTheDocument();
  });
});

describe('Preferências', () => {
  it('as chaves de animações e sons ligam e desligam e ficam salvas', async () => {
    render(<PreferencesPage />);
    const motion = screen.getByRole('switch', { name: 'Animações' });
    expect(motion).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(motion);
    expect(motion).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.dataset.motion).toBe('off');

    const sounds = screen.getByRole('switch', { name: 'Sons da sala' });
    await userEvent.click(sounds);
    expect(sounds).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem('screem-sounds')).toBe('off');
  });

  it('o modo é escolhido à parte da cor', async () => {
    render(<PreferencesPage />);
    const modes = screen.getByRole('radiogroup', { name: 'Modo' });
    await userEvent.click(within(modes).getByRole('radio', { name: 'Claro' }));
    expect(document.documentElement.dataset.mode).toBe('light');
    const colors = screen.getByRole('radiogroup', { name: 'Cor dos detalhes' });
    // Os temas: Screen, Synthwave, Pôr do sol, Acelera, Gelo e o Clássico (o de antes).
    expect(
      within(colors)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual([
      expect.stringContaining('Screen'),
      expect.stringContaining('Synthwave'),
      expect.stringContaining('Pôr do sol'),
      expect.stringContaining('Acelera'),
      expect.stringContaining('Gelo'),
      expect.stringContaining('Clássico'),
    ]);
  });
});

describe('Janela de tema', () => {
  it('abre, troca a cor e o modo e fecha com Esc', async () => {
    render(<ThemeToggle variant="menu" />);
    await userEvent.click(screen.getByRole('button', { name: /Trocar tema/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: /Acelera/ }));
    expect(document.documentElement.dataset.theme).toBe('acelera');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Claro' }));
    expect(document.documentElement.dataset.mode).toBe('light');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('Palco', () => {
  const pub = () =>
    ({
      track: { attach: vi.fn(), detach: vi.fn() },
      isMuted: false,
    }) as unknown as TrackPublication;
  const tile = (over: Partial<Tile> = {}): Tile => ({
    identity: 'a',
    name: 'Ana',
    role: 'MEMBER',
    avatarUrl: null,
    isLocal: false,
    isSpeaking: false,
    canPublish: true,
    micOn: true,
    cameraPub: undefined,
    screenPub: undefined,
    screenPublished: false,
    ...over,
  });

  it('com 3 ou mais pessoas o mosaico vira grade uniforme', () => {
    const { container } = render(
      <Stage
        layout="mosaic"
        tiles={[
          tile(),
          tile({ identity: 'b', name: 'Beto' }),
          tile({ identity: 'c', name: 'Caio' }),
        ]}
      />,
    );
    expect(container.querySelector('[data-layout="mosaic"]')).toHaveAttribute('data-dense', 'true');
  });

  it('no toque, tocar no vídeo mostra o botão de fixar', () => {
    render(<Stage tiles={[tile({ cameraPub: pub() })]} />);
    const figure = screen.getByTestId('tile');
    expect(figure).not.toHaveAttribute('data-reveal');
    // O jsdom não monta PointerEvent com pointerType: cria o "toque" na mão.
    const touch = new MouseEvent('pointerup', { bubbles: true });
    Object.defineProperty(touch, 'pointerType', { value: 'touch' });
    act(() => {
      figure.dispatchEvent(touch);
    });
    expect(figure).toHaveAttribute('data-reveal', 'true');
  });

  it('até chegar o primeiro quadro a câmera mostra a foto da pessoa, não um quadro preto', () => {
    render(<Stage tiles={[tile({ cameraPub: pub() })]} />);
    expect(screen.getByTestId('video-waiting')).toBeInTheDocument();
    act(() => {
      screen.getByLabelText('Câmera de Ana').dispatchEvent(new Event('loadeddata'));
    });
    expect(screen.queryByTestId('video-waiting')).not.toBeInTheDocument();
  });

  it('o mouse não liga o "toque" (o botão aparece pelo hover)', () => {
    render(<Stage tiles={[tile({ cameraPub: pub() })]} />);
    const figure = screen.getByTestId('tile');
    fireEvent.pointerUp(figure, { pointerType: 'mouse' });
    expect(figure).not.toHaveAttribute('data-reveal');
  });
});

describe('Login', () => {
  it('mostra a frase e o único botão de entrar', async () => {
    mockMe(makeUser());
    vi.spyOn(api.auth, 'me').mockRejectedValue(
      Object.assign(new Error('x'), { status: 401, code: 'UNAUTHENTICATED' }),
    );
    renderWithApp(<LoginPage />, { route: '/login', path: '/login' });
    expect(await screen.findByRole('link', { name: /Entrar com Discord/ })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'As calls do Acelera DEV, no navegador.' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Entrar com Discord/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Conhecer o screen' })).toHaveAttribute(
      'href',
      '/sobre',
    );
  });
});

describe('Painel: atalhos', () => {
  const stub = () => {
    vi.spyOn(api.rooms, 'list').mockResolvedValue({ data: [], page: { next: null, limit: 50 } });
    vi.spyOn(api.meetings, 'list').mockResolvedValue([]);
  };

  it('admin vê os atalhos', async () => {
    stub();
    vi.spyOn(api.settings, 'get').mockResolvedValue({
      liveChannelIds: ['1'],
      liveCategoryId: null,
      announceChannelId: '2',
      logChannelId: '3',
    } as never);
    mockMe(makeUser({ role: 'ADMIN' }));
    renderWithApp(<AdminHomePage />, { route: '/admin', path: '/admin' });
    const nav = await screen.findByRole('navigation', { name: 'Atalhos' });
    expect(within(nav).getByRole('link', { name: /Nova reunião/ })).toHaveAttribute(
      'href',
      '/admin/reunioes',
    );
  });

  it('moderador não vê atalhos de páginas que são só de admin', async () => {
    stub();
    mockMe(makeUser({ role: 'MOD' }));
    renderWithApp(<AdminHomePage />, { route: '/admin', path: '/admin' });
    expect(
      await screen.findByRole('heading', { name: /Sessões de live agora/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Atalhos' })).not.toBeInTheDocument();
  });
});

describe('Gravações: resumo', () => {
  it('conta as prontas, o espaço, o tempo e as que vencem logo', async () => {
    const rec = (over: Partial<Recording>): Recording => ({
      id: 'r1',
      roomId: 'R',
      title: 'Reunião',
      mode: 'GRID',
      targetUserId: null,
      status: 'READY',
      error: null,
      sizeBytes: 300 * 1024 ** 2,
      durationSec: 1800,
      startedBy: '1',
      startedAt: '2026-11-01T10:00:00.000Z',
      endedAt: '2026-11-01T10:30:00.000Z',
      expiresAt: '2026-11-12T10:00:00.000Z',
      daysLeft: 2,
      downloaded: false,
      ...over,
    });
    vi.spyOn(api.recordings, 'list').mockResolvedValue([
      rec({}),
      rec({ id: 'r2', daysLeft: 8, sizeBytes: 400 * 1024 ** 2 }),
    ]);
    render(
      <MemoryRouter>
        <RecordingsPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Prontas para baixar')).toBeInTheDocument();
    expect(screen.getByText('700 MB')).toBeInTheDocument();
    expect(screen.getByText('60 min')).toBeInTheDocument();
    expect(screen.getByText('Baixe antes de serem apagadas')).toBeInTheDocument();
  });
});

describe('Menu da conta (rodapé do menu lateral)', () => {
  const renderShell = () =>
    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<p>início</p>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

  it('abre por cima do cartão, fecha com Esc e o foco volta para o cartão', async () => {
    mockMe(makeUser({ displayName: 'Will' }));
    renderShell();
    const account = await screen.findByRole('button', { name: 'Sua conta' });
    expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument();
    await userEvent.click(account);
    expect(account).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(account).toHaveAttribute('aria-expanded', 'false');
    expect(account).toHaveFocus();
  });

  it('fecha clicando fora', async () => {
    mockMe(makeUser());
    renderShell();
    const account = await screen.findByRole('button', { name: 'Sua conta' });
    await userEvent.click(account);
    await userEvent.click(screen.getByText('início'));
    expect(account).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('Gaveta do celular', () => {
  it('a barra de cima escurece junto com a página; o X continua no toque e tocar no escuro fecha', async () => {
    mockMe(makeUser());
    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<p>início</p>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );
    const bar = container.querySelector('.hub-mobilebar')!;
    expect(bar.querySelector('.hub-mobilebar-scrim')).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir menu' }));
    expect(bar.querySelector('.hub-mobilebar-scrim')).not.toBeNull();
    // O X fica depois do escuro (por cima dele) e fecha a gaveta.
    const close = screen.getByRole('button', { name: 'Fechar menu' });
    expect(close).toHaveClass('hub-mobilebar-toggle');
    await userEvent.click(close);
    expect(bar.querySelector('.hub-mobilebar-scrim')).toBeNull();
    // Tocar no escuro da barra também fecha.
    await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
    await userEvent.click(bar.querySelector('.hub-mobilebar-scrim')!);
    expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });
});

describe('Avatar: foto que não carrega', () => {
  it('vira as iniciais (nunca imagem quebrada)', async () => {
    const { Avatar } = await import('../shared/ui/ui');
    const { container } = render(<Avatar name="Will Radoux" url="https://cdn.exemplo/velha.png" />);
    const img = container.querySelector('img')!;
    fireEvent.error(img);
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('WR');
  });
});
