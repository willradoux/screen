import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TrackPublication } from 'livekit-client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastViewport, useToasts } from '../../shared/ui/Toasts';
import { api } from '../../shared/lib/api';
import { useAsync } from '../../shared/lib/useAsync';
import { LobbyContext } from '../../shared/lib/lobby';
import { Stage } from '../call/Stage';
import type { Tile } from '../call/useParticipants';
import { apiError, makeMeeting, makeRoom } from '../../test/helpers';
import { HomePage } from './HomePage';
import { MeetingsPage } from '../meetings/MeetingsPage';

const inRouter = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);
afterEach(() => vi.useRealTimers());

describe('HomePage', () => {
  it('lista as salas com status, ocupação e link para entrar', async () => {
    vi.spyOn(api.rooms, 'list').mockResolvedValue({
      data: [
        makeRoom({ id: 'AAAAAAAAAAAAAAAAAAAAAA', title: 'Live - Live 1', participantCount: 1 }),
        makeRoom({ id: 'BBBBBBBBBBBBBBBBBBBBBB', title: 'Live - Live 2', participantCount: 4 }),
      ],
      page: { next: null, limit: 50 },
    });
    inRouter(<HomePage />);

    expect(await screen.findByText('Live - Live 1')).toBeInTheDocument();
    expect(screen.getAllByText('Ao vivo')).toHaveLength(2);
    expect(screen.getByText(/1 assistindo/)).toBeInTheDocument();
    expect(screen.getByText(/4 assistindo/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Entrar' });
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/call/AAAAAAAAAAAAAAAAAAAAAA',
      '/call/BBBBBBBBBBBBBBBBBBBBBB',
    ]);
  });

  it('sem salas: explica como abrir uma', async () => {
    vi.spyOn(api.rooms, 'list').mockResolvedValue({ data: [], page: { next: null, limit: 50 } });
    inRouter(<HomePage />);
    expect(await screen.findByText(/Nenhuma sala aberta agora/)).toBeInTheDocument();
    expect(screen.getByText(/canal de voz da categoria de lives/i)).toBeInTheDocument();
  });

  it('erro: mostra o motivo; "Atualizar" tenta de novo', async () => {
    const list = vi.spyOn(api.rooms, 'list').mockRejectedValueOnce(apiError(0, 'NETWORK_ERROR'));
    inRouter(<HomePage />);
    expect(await screen.findByText(/Sem conexão com o servidor/)).toBeInTheDocument();

    list.mockResolvedValue({
      data: [makeRoom({ title: 'Live - Live 3' })],
      page: { next: null, limit: 50 },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(await screen.findByText('Live - Live 3')).toBeInTheDocument();
  });
});

describe('HomePage + lobby da casca', () => {
  it('usa as calls do lobby (as mesmas da coluna) sem buscar de novo; "Atualizar" pede ao lobby', async () => {
    vi.spyOn(api.rooms, 'list').mockResolvedValue({
      data: [makeRoom({ title: 'Live - Live 1' })],
      page: { next: null, limit: 50 },
    });
    const callsList = vi.spyOn(api.calls, 'list');
    const reloadLobby = vi.fn();
    const person = (id: string, name: string) => ({
      userId: id,
      displayName: name,
      avatarUrl: null,
    });
    inRouter(
      <LobbyContext.Provider
        value={{
          calls: [
            {
              id: 'c1',
              name: 'call-geral',
              roomId: null,
              mediaState: null,
              roomParticipants: null,
              members: [person('1', 'Will'), person('2', 'Beto'), person('3', 'Ana')],
            },
          ],
          meetings: [],
          failed: false,
          reload: reloadLobby,
        }}
      >
        <HomePage />
      </LobbyContext.Provider>,
    );
    expect(await screen.findByText('Live - Live 1')).toBeInTheDocument();
    const hero = screen.getByRole('region', { name: 'Agora no Acelera' });
    expect(hero).toHaveTextContent('3 pessoas na voz');
    expect(callsList).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(reloadLobby).toHaveBeenCalledTimes(1);
  });

  it('call com mais de 30 pessoas: banner e card contam pelo memberCount, não pelos avatares', async () => {
    vi.spyOn(api.rooms, 'list').mockResolvedValue({ data: [], page: { next: null, limit: 50 } });
    const members = Array.from({ length: 30 }, (_, i) => ({
      userId: String(i),
      displayName: `P${i}`,
      avatarUrl: null,
    }));
    inRouter(
      <LobbyContext.Provider
        value={{
          calls: [
            {
              id: 'c1',
              name: 'lotada',
              roomId: null,
              mediaState: null,
              roomParticipants: null,
              members,
              memberCount: 45,
            },
          ],
          meetings: [],
          failed: false,
          reload: () => {},
        }}
      >
        <HomePage />
      </LobbyContext.Provider>,
    );
    const hero = await screen.findByRole('region', { name: 'Agora no Acelera' });
    expect(hero).toHaveTextContent('45 pessoas na voz');
    const card = screen.getByTestId('call');
    expect(card).toHaveTextContent('45 pessoas na voz');
    expect(within(card).getByText('+41')).toBeInTheDocument(); // 4 avatares + 41
  });

  it('calls ainda sem chegar: o banner não afirma 0 pessoas (carregando ou o aviso da coluna)', async () => {
    vi.spyOn(api.rooms, 'list').mockResolvedValue({
      data: [makeRoom({ title: 'Live - Live 1' })],
      page: { next: null, limit: 50 },
    });
    const lobby = (failed: boolean) => (
      <MemoryRouter>
        <LobbyContext.Provider value={{ calls: null, meetings: [], failed, reload: () => {} }}>
          <HomePage />
        </LobbyContext.Provider>
      </MemoryRouter>
    );
    const { rerender } = render(lobby(false));
    expect(await screen.findByText('Live - Live 1')).toBeInTheDocument();
    const hero = screen.getByRole('region', { name: 'Agora no Acelera' });
    expect(hero).toHaveTextContent('Carregando calls…');
    expect(hero).not.toHaveTextContent(/na voz/);

    rerender(lobby(true));
    expect(hero).toHaveTextContent('Não deu pra carregar as calls. Tentando de novo…');
    expect(hero).not.toHaveTextContent(/\b0 pessoas/);
  });
});

describe('MeetingsPage', () => {
  it('destaca a próxima reunião com contagem regressiva e lembretes', async () => {
    const soon = new Date(Date.now() + 3 * 3_600_000 + 5 * 60_000).toISOString();
    vi.spyOn(api.meetings, 'list').mockResolvedValue([
      makeMeeting({ id: 'AAAAAAAAAAAAAAAAAAAAAA', title: 'Reunião de hoje', startsAt: soon }),
      makeMeeting({ id: 'BBBBBBBBBBBBBBBBBBBBBB', title: 'Reunião aberta', status: 'OPEN' }),
    ]);
    inRouter(<MeetingsPage />);

    expect(await screen.findByRole('region', { name: 'Próxima reunião' })).toBeInTheDocument();
    expect(screen.getByText(/começa em 3 h/)).toBeInTheDocument();
    expect(screen.getByText(/Lembretes no Discord: 1 d, 1 h, 5 min antes/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute(
      'href',
      '/call/BBBBBBBBBBBBBBBBBBBBBB',
    );
  });

  it('sem reuniões e com erro', async () => {
    vi.spyOn(api.meetings, 'list').mockResolvedValueOnce([]);
    const { unmount } = inRouter(<MeetingsPage />);
    expect(await screen.findByText('Nenhuma reunião agendada.')).toBeInTheDocument();
    unmount();

    vi.spyOn(api.meetings, 'list').mockRejectedValue(apiError(500, 'INTERNAL_ERROR'));
    inRouter(<MeetingsPage />);
    expect(await screen.findByText(/Erro interno/)).toBeInTheDocument();
  });
});

describe('useAsync', () => {
  it('ignora a resposta de uma chamada antiga quando há uma mais nova', async () => {
    let resolveFirst!: (v: string) => void;
    const loader = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce('segunda');
    const { result } = renderHook(() => useAsync(loader));

    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.state).toEqual({ status: 'ready', data: 'segunda' });

    await act(async () => resolveFirst('primeira (velha)'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'segunda' });
  });
});

describe('Toasts', () => {
  function Demo() {
    const t = useToasts(1000);
    return (
      <>
        <button onClick={() => t.info('tudo certo')}>info</button>
        <button onClick={() => t.error('deu ruim')}>erro</button>
        <ToastViewport toasts={t.toasts} onDismiss={t.dismiss} />
      </>
    );
  }

  it('aparece, tem papel de alerta quando é erro, fecha no X e some sozinho', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Demo />);

    await user.click(screen.getByText('info'));
    expect(screen.getByRole('status')).toHaveTextContent('tudo certo');
    await user.click(screen.getByText('erro'));
    expect(screen.getByRole('alert')).toHaveTextContent('deu ruim');

    await user.click(within(screen.getByRole('status')).getByRole('button', { name: /fechar/i }));
    expect(screen.queryByText('tudo certo')).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(screen.queryByText('deu ruim')).not.toBeInTheDocument();
  });

  it('o mesmo aviso não aparece repetido', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    for (let i = 0; i < 6; i++) await user.click(screen.getByText('info'));
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('guarda no máximo 4 avisos diferentes de uma vez', async () => {
    function Many() {
      const t = useToasts(1000);
      let n = 0;
      return (
        <>
          <button onClick={() => t.info(`aviso ${++n}-${Math.random()}`)}>novo</button>
          <ToastViewport toasts={t.toasts} onDismiss={t.dismiss} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Many />);
    for (let i = 0; i < 6; i++) await user.click(screen.getByText('novo'));
    expect(screen.getAllByRole('status')).toHaveLength(4);
  });
});

describe('Stage (layout dos vídeos)', () => {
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
    canPublish: false,
    micOn: true,
    cameraPub: undefined,
    screenPub: undefined,
    screenPublished: false,
    ...over,
  });

  it('sem tela compartilhada: grade com todo mundo, e avatar quando não há câmera', () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana' }),
          tile({ identity: 'b', name: 'Beto', isLocal: true }),
        ]}
      />,
    );
    expect(screen.getAllByTestId('tile')).toHaveLength(2);
    expect(screen.queryByTestId('screen-tile')).not.toBeInTheDocument();
    expect(screen.getByText('Beto (você)')).toBeInTheDocument();
  });

  it('quem fala ganha destaque', () => {
    render(<Stage tiles={[tile({ isSpeaking: true })]} />);
    expect(screen.getByTestId('tile')).toHaveAttribute('data-speaking', 'true');
  });

  it('mostra papel de moderação e estado do microfone', () => {
    render(<Stage tiles={[tile({ role: 'MOD', micOn: false })]} />);
    expect(screen.getByText('Moderador')).toBeInTheDocument();
    expect(screen.getByText('Microfone desligado')).toBeInTheDocument();
  });

  it('com tela compartilhada: a tela vira o destaque e as pessoas ficam numa faixa', () => {
    const camera = pub();
    const screenShare = pub();
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', screenPub: screenShare }),
          tile({ identity: 'b', name: 'Beto', cameraPub: camera }),
        ]}
      />,
    );
    expect(screen.getByTestId('screen-tile')).toHaveTextContent('Tela de Ana');
    expect(screen.getAllByTestId('tile')).toHaveLength(2); // todos continuam visíveis
    // o vídeo é ligado ao elemento <video> (e fica mudo: o áudio vai à parte)
    expect(vi.mocked(screenShare.track!.attach)).toHaveBeenCalled();
    expect(vi.mocked(camera.track!.attach)).toHaveBeenCalled();
    expect(screen.getByLabelText('Tela de Ana')).toHaveProperty('muted', true);
  });

  it('duas telas: as duas aparecem', () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', screenPub: pub() }),
          tile({ identity: 'b', name: 'Beto', screenPub: pub() }),
        ]}
      />,
    );
    expect(screen.getAllByTestId('screen-tile')).toHaveLength(2);
  });

  it('palco ligado e vazio: avisa, mostra a plateia e o admin pode subir a si mesmo', async () => {
    const onStageSelf = vi.fn();
    render(
      <Stage
        lectureMode
        onStageSelf={onStageSelf}
        tiles={[tile({ identity: 'a' }), tile({ identity: 'b' }), tile({ identity: 'c' })]}
      />,
    );
    expect(screen.getByTestId('empty-stage')).toHaveTextContent('O palco está vazio.');
    expect(screen.getByTestId('audience-count')).toHaveTextContent('Na plateia: 3 pessoas');
    await userEvent.click(screen.getByRole('button', { name: 'Subir ao palco' }));
    expect(onStageSelf).toHaveBeenCalled();
  });

  it('palco ligado: só aparece quem está no palco; a plateia vira número', () => {
    render(
      <Stage
        lectureMode
        tiles={[
          tile({ identity: 'a', name: 'Palestrante', canPublish: true }),
          ...Array.from({ length: 200 }, (_, i) => tile({ identity: `p${i}`, name: `P${i}` })),
        ]}
      />,
    );
    expect(screen.getAllByTestId('tile')).toHaveLength(1);
    expect(screen.getByTestId('audience-count')).toHaveTextContent('Na plateia: 200 pessoas');
  });

  it('sala comum (8 pessoas, quase todas só ouvindo): todo mundo aparece no palco', () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'cam', cameraPub: pub() }),
          ...Array.from({ length: 7 }, (_, i) => tile({ identity: `q${i}`, micOn: false })),
        ]}
      />,
    );
    expect(screen.getAllByTestId('tile')).toHaveLength(8);
    expect(screen.queryByTestId('audience-count')).not.toBeInTheDocument();
  });

  it('sala grande sem palco: só quem transmite ou fala ganha quadrado', () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'cam', cameraPub: pub(), micOn: false }),
          ...Array.from({ length: 40 }, (_, i) => tile({ identity: `q${i}`, micOn: false })),
        ]}
      />,
    );
    expect(screen.getAllByTestId('tile')).toHaveLength(1);
    expect(screen.getByTestId('audience-count')).toHaveTextContent('Só ouvindo: 40 pessoas');
  });

  it('fixar põe a pessoa em destaque; fixar de novo solta', async () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub() }),
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Fixar Beto' }));
    expect(screen.getByRole('button', { name: 'Desafixar Beto' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getAllByTestId('tile')).toHaveLength(2); // Beto grande + Ana na faixa
    await userEvent.click(screen.getByRole('button', { name: 'Desafixar Beto' }));
    expect(screen.getByRole('button', { name: 'Fixar Beto' })).toBeInTheDocument();
  });

  it('fixar quem compartilha tela mostra a tela dele como destaque', async () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', screenPub: pub() }),
          tile({ identity: 'b', name: 'Beto', screenPub: pub() }),
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Fixar tela de Beto' }));
    // A tela fixada fica grande; a da Ana vai para a faixa (dá para fixar dali também).
    const big = document.querySelector('.stage-focus > .stage-cell')!;
    expect(big).toHaveTextContent('Tela de Beto');
  });

  it('dá para fixar a câmera de quem compartilha a tela (e não a tela)', async () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub(), screenPub: pub() }),
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Fixar Beto' }));
    const big = document.querySelector('.stage-focus > .stage-cell')!;
    expect(big.querySelector('[data-testid=tile]')).toHaveTextContent('Beto');
    expect(screen.getByRole('button', { name: 'Desafixar Beto' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fixar tela de Beto' })).toBeInTheDocument();
  });

  it('dá para fixar vários (telas e câmeras): ficam em destaque numa grade e o resto na faixa', async () => {
    render(
      <Stage
        layout="mosaic"
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub(), screenPub: pub() }),
          tile({ identity: 'c', name: 'Caio', cameraPub: pub(), screenPub: pub() }),
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Fixar tela de Beto' }));
    expect(screen.queryByTestId('pinned-grid')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fixar tela de Caio' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fixar Ana' }));

    const grid = screen.getByTestId('pinned-grid');
    expect(grid.querySelectorAll(':scope > .stage-cell')).toHaveLength(3);
    expect(grid.style.getPropertyValue('--cols')).toBe('2');
    expect(within(grid).getAllByTestId('screen-tile')).toHaveLength(2);
    expect(within(grid).getByRole('button', { name: 'Desafixar Ana' })).toBeInTheDocument();
    // As câmeras de Beto e Caio continuam na faixa (dá para fixar dali também).
    expect(document.querySelectorAll('.stage-strip > .stage-thumb')).toHaveLength(2);

    // Soltar um: os outros continuam fixados e a grade se ajusta.
    await userEvent.click(screen.getByRole('button', { name: 'Desafixar tela de Beto' }));
    expect(screen.getByTestId('pinned-grid').querySelectorAll(':scope > .stage-cell')).toHaveLength(
      2,
    );
    expect(document.querySelectorAll('.stage-strip > .stage-thumb')).toHaveLength(3);

    // Soltar todos: volta ao layout escolhido (mosaico).
    await userEvent.click(screen.getByRole('button', { name: 'Desafixar tela de Caio' }));
    await userEvent.click(screen.getByRole('button', { name: 'Desafixar Ana' }));
    expect(document.querySelector('[data-layout="mosaic"]')).toBeInTheDocument();
  });

  it('fixar tudo: sem faixa; quem saiu da sala deixa de contar', () => {
    const tiles = [
      tile({ identity: 'a', name: 'Ana', cameraPub: pub() }),
      tile({ identity: 'b', name: 'Beto', cameraPub: pub() }),
    ];
    const { rerender } = render(
      <Stage tiles={tiles} pinnedIds={['cam:a', 'b', 'cam:b', 'x']} onPinnedChange={vi.fn()} />,
    );
    expect(screen.getByTestId('pinned-grid').querySelectorAll(':scope > .stage-cell')).toHaveLength(
      2,
    );
    expect(document.querySelector('.stage-strip')).not.toBeInTheDocument();

    rerender(
      <Stage tiles={tiles.slice(0, 1)} pinnedIds={['cam:a', 'b']} onPinnedChange={vi.fn()} />,
    );
    expect(screen.queryByTestId('pinned-grid')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desafixar Ana' })).toBeInTheDocument();
  });

  it('palco controlado: fixar acrescenta à lista; clicar no destaque do admin solta', async () => {
    const onPinnedChange = vi.fn();
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub() }),
        ]}
        pinnedIds={['a']}
        onPinnedChange={onPinnedChange}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Fixar Beto' }));
    expect(onPinnedChange).toHaveBeenLastCalledWith(['a', 'cam:b']);
    await userEvent.click(screen.getByRole('button', { name: 'Desafixar Ana' }));
    expect(onPinnedChange).toHaveBeenLastCalledWith([]);
  });

  it('automático: a tela tem prioridade; sem tela, quem está falando fica grande', () => {
    const { rerender } = render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub(), isSpeaking: true }),
        ]}
      />,
    );
    const big = () => document.querySelector('.stage-focus > .stage-cell')!;
    expect(big()).toHaveTextContent('Beto');
    rerender(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub(), screenPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub(), isSpeaking: true }),
        ]}
      />,
    );
    expect(big()).toHaveTextContent('Tela de Ana');
  });

  it('mosaico com tela: a tela fica grande e quem está só no áudio vira quadro compacto ao lado', () => {
    render(
      <Stage
        layout="mosaic"
        tiles={[
          tile({ identity: 'm', name: 'Mauro', screenPub: pub() }),
          tile({ identity: 'a', name: 'Ana' }),
          tile({ identity: 'b', name: 'Beto', isSpeaking: true }),
          tile({ identity: 'c', name: 'Caio', cameraPub: pub() }),
        ]}
      />,
    );
    const root = document.querySelector('[data-layout="mosaic"]')!;
    expect(root).toHaveAttribute('data-split');
    expect(root.querySelector('.stage-split-main')).toHaveTextContent('Tela de Mauro');
    const side = screen.getByRole('group', { name: 'Pessoas na chamada' });
    // Câmera primeiro; quem está só no áudio, compacto (sem maximizar), com nome e microfone.
    const people = within(side).getAllByTestId('tile');
    expect(people.map((t) => t.getAttribute('data-voice-id'))).toEqual(['c', 'm', 'a', 'b']);
    expect(people[0]).not.toHaveAttribute('data-compact');
    expect(people[3]).toHaveAttribute('data-compact');
    expect(people[3]).toHaveAttribute('data-speaking');
    expect(within(side).queryByRole('button', { name: 'Maximizar Beto' })).not.toBeInTheDocument();
    expect(within(side).getByRole('button', { name: 'Opções de Beto' })).toBeInTheDocument();
  });

  it('automático só com áudio: mosaico de avatares, sem destaque pulando', () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', isSpeaking: true }),
          tile({ identity: 'b', name: 'Beto' }),
          tile({ identity: 'c', name: 'Caio' }),
        ]}
      />,
    );
    expect(document.querySelector('.stage-focus')).not.toBeInTheDocument();
    expect(document.querySelector('.stage-mosaic')).toBeInTheDocument();
  });

  it('mosaico com câmeras e gente só no áudio (sem tela): câmeras grandes, áudio compacto ao lado', () => {
    render(
      <Stage
        layout="mosaic"
        tiles={[
          tile({ identity: 'a', name: 'Ana' }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub() }),
          tile({ identity: 'c', name: 'Caio' }),
          tile({ identity: 'd', name: 'Duda', cameraPub: pub() }),
        ]}
      />,
    );
    const root = document.querySelector('[data-layout="mosaic"]')!;
    expect(root).toHaveAttribute('data-split');
    const main = root.querySelector('.stage-split-main')!;
    expect(
      within(main as HTMLElement)
        .getAllByTestId('tile')
        .map((t) => t.getAttribute('data-voice-id')),
    ).toEqual(['b', 'd']);
    const side = within(screen.getByRole('group', { name: 'Pessoas na chamada' })).getAllByTestId(
      'tile',
    );
    expect(side.map((t) => t.getAttribute('data-voice-id'))).toEqual(['a', 'c']);
    side.forEach((t) => expect(t).toHaveAttribute('data-compact'));
  });

  it('automático sem nada fixado e sem vídeo, com muita gente: continua mosaico de avatares', () => {
    render(
      <Stage
        layout="auto"
        tiles={Array.from({ length: 12 }, (_, i) =>
          tile({ identity: `v${i}`, name: `V${i}`, isSpeaking: i === 3 }),
        )}
      />,
    );
    const root = document.querySelector('[data-layout="mosaic"]')!;
    expect(root).toHaveClass('stage-mosaic');
    expect(root).not.toHaveAttribute('data-split');
    expect(document.querySelector('.stage-focus')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('tile')).toHaveLength(12);
    // Nenhum quadro compacto: sem vídeo no palco, todo mundo é avatar do mesmo tamanho.
    expect(document.querySelector('[data-compact]')).not.toBeInTheDocument();
  });

  // Regressão: a grade media o próprio palco (ResizeObserver) e piscava trocando de layout.
  it('o layout não depende de medir o palco: mudanças de tamanho não mexem na grade', () => {
    const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
    const Original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      private entry: { cb: ResizeObserverCallback; targets: Element[] };
      constructor(cb: ResizeObserverCallback) {
        this.entry = { cb, targets: [] };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.targets.push(el);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const tiles = [
        tile({ identity: 'm', name: 'Mauro', screenPub: pub() }),
        tile({ identity: 'c', name: 'Caio', cameraPub: pub() }),
        ...Array.from({ length: 18 }, (_, i) => tile({ identity: `p${i}`, name: `P${i}` })),
      ];
      const { rerender } = render(<Stage layout="mosaic" tiles={tiles} />);
      const shape = () => {
        const root = document.querySelector('[data-layout]')!;
        return {
          layout: root.getAttribute('data-layout'),
          split: root.hasAttribute('data-split'),
          sideMany: root.hasAttribute('data-side-many'),
          className: root.className,
          main: [...root.querySelectorAll('.stage-split-main > .stage-cell')].map(
            (c) => c.textContent,
          ),
          side: [...root.querySelectorAll('.stage-side [data-voice-id]')].map((t) =>
            t.getAttribute('data-voice-id'),
          ),
        };
      };
      const before = shape();
      expect(before.split).toBe(true);
      // A tela na área grande; na coluna, a câmera do Caio, o Mauro e as 18 pessoas.
      expect(before.main).toHaveLength(1);
      expect(before.main[0]).toContain('Tela de Mauro');
      expect(before.side).toHaveLength(20);

      // Nada do palco (raiz, área grande, coluna, células) é observado.
      const watched = observers.flatMap((o) => o.targets);
      expect(watched.some((el) => /\bstage-/.test(el.className))).toBe(false);

      // Mesmo que algum observador dispare com tamanhos malucos, e o palco seja redesenhado
      // várias vezes, a estrutura continua a mesma (nada de piscar).
      for (const size of [10, 4000, 320]) {
        act(() =>
          observers.forEach((o) =>
            o.cb(
              o.targets.map(
                (target) =>
                  ({
                    target,
                    contentRect: { width: size, height: size },
                  }) as unknown as ResizeObserverEntry,
              ),
              {} as ResizeObserver,
            ),
          ),
        );
        rerender(<Stage layout="mosaic" tiles={[...tiles]} />);
        expect(shape()).toEqual(before);
      }
    } finally {
      globalThis.ResizeObserver = Original;
    }
  });

  it('cartão "Só ouvindo": texto e testid seguem lá em todos os layouts', () => {
    const crowd = Array.from({ length: 30 }, (_, i) =>
      tile({ identity: `q${i}`, name: `Q${i}`, micOn: false }),
    );
    const cases = [
      // mosaico só de câmeras
      {
        layout: 'mosaic' as const,
        tiles: [tile({ identity: 'c', cameraPub: pub(), micOn: false })],
      },
      // split (tela + câmera)
      {
        layout: 'mosaic' as const,
        tiles: [
          tile({ identity: 'm', screenPub: pub(), micOn: false }),
          tile({ identity: 'c', cameraPub: pub(), micOn: false }),
        ],
      },
      // automático com destaque e faixa
      {
        layout: 'auto' as const,
        tiles: [
          tile({ identity: 'm', screenPub: pub(), micOn: false }),
          tile({ identity: 'c', cameraPub: pub(), micOn: false }),
        ],
      },
    ];
    for (const c of cases) {
      const { unmount } = render(<Stage layout={c.layout} tiles={[...c.tiles, ...crowd]} />);
      const card = screen.getByTestId('audience-count');
      expect(card).toHaveTextContent('Só ouvindo: 30 pessoas');
      expect(card.querySelector('.stage-audience-label')).toHaveTextContent('Só ouvindo');
      expect(card.querySelector('.stage-audience-count')).toHaveTextContent('30 pessoas');
      unmount();
    }
    render(
      <Stage
        tiles={[
          tile({ identity: 'c', cameraPub: pub(), micOn: false }),
          ...Array.from({ length: 24 }, (_, i) =>
            tile({ identity: `q${i}`, name: `Q${i}`, micOn: false }),
          ),
        ]}
      />,
    );
    expect(screen.getByTestId('audience-count')).toHaveTextContent('Só ouvindo: 24 pessoas');
  });

  it('zoom só na tela dos outros: quem compartilha não tem zoom na própria tela', () => {
    render(
      <Stage
        layout="mosaic"
        tiles={[
          tile({ identity: 'me', name: 'Eu', isLocal: true, screenPub: pub() }),
          tile({ identity: 'b', name: 'Beto', screenPub: pub() }),
        ]}
      />,
    );
    expect(screen.getByRole('group', { name: 'Zoom na tela de Beto' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Zoom na tela de Eu' })).not.toBeInTheDocument();
  });

  it('maximizar e tela cheia: botões lado a lado, troca pela miniatura e restaura', async () => {
    render(
      <Stage
        tiles={[
          tile({ identity: 'a', name: 'Ana', cameraPub: pub(), screenPub: pub() }),
          tile({ identity: 'b', name: 'Beto', cameraPub: pub() }),
        ]}
      />,
    );
    // Os botões do vídeo ficam numa fileira só (nenhum por cima do outro).
    const max = screen.getByRole('button', { name: 'Maximizar tela de Ana' });
    const full = screen.getByRole('button', { name: 'Tela cheia: tela de Ana' });
    const pin = screen.getByRole('button', { name: 'Fixar tela de Ana' });
    expect(max.parentElement).toBe(full.parentElement);
    expect(pin.parentElement).toBe(max.parentElement);

    await userEvent.click(max);
    const main = () => document.querySelector('.stage-max-main')!;
    expect(main()).toHaveTextContent('Tela de Ana');
    // Maximizado, o vídeo não repete os próprios botões: a barra do canto cuida.
    expect(
      within(main() as HTMLElement).queryByRole('button', { name: /Maximizar|Fixar/ }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Tela cheia' })).toBeInTheDocument();

    const strip = screen.getByRole('group', { name: 'Trocar o vídeo em destaque' });
    await userEvent.click(within(strip).getByRole('button', { name: 'Ver em destaque: Beto' }));
    expect(main()).toHaveTextContent('Beto');

    await userEvent.click(screen.getByRole('button', { name: 'Restaurar' }));
    expect(document.querySelector('.stage-max')).not.toBeInTheDocument();
  });

  it('Esc sai do maximizado', async () => {
    render(<Stage tiles={[tile({ identity: 'b', name: 'Beto', cameraPub: pub() })]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Maximizar Beto' }));
    expect(document.querySelector('.stage-max')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('.stage-max')).not.toBeInTheDocument();
  });

  it('a sua própria tela: prévia congelada enquanto você está no Screen, e anda quando você sai', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    render(
      <Stage
        layout="mosaic"
        tiles={[
          tile({ identity: 'me', name: 'Eu', isLocal: true, screenPub: pub() }),
          tile({ identity: 'b', name: 'Beto', screenPub: pub() }),
        ]}
      />,
    );
    expect(screen.getByLabelText('A sua tela (prévia)')).toBeInTheDocument();
    expect(screen.getByText('Prévia pausada enquanto você está no Screen')).toBeInTheDocument();
    // Sem maximizar/tela cheia na própria tela (seria o espelho infinito); na dos outros, tem.
    expect(screen.queryByRole('button', { name: 'Tela cheia: tela de Eu' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tela cheia: tela de Beto' })).toBeInTheDocument();

    // Foi para outra janela: a prévia volta a andar.
    focus.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(screen.queryByText('Prévia pausada enquanto você está no Screen')).toBeNull();
    focus.mockRestore();
  });

  it('solta o vídeo do elemento quando o componente sai da tela', () => {
    const camera = pub();
    const { unmount } = render(<Stage tiles={[tile({ cameraPub: camera })]} />);
    unmount();
    expect(vi.mocked(camera.track!.detach)).toHaveBeenCalled();
  });

  describe('quadros 16:9 (sem medir o palco)', () => {
    const cams = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        tile({ identity: `c${i}`, name: `Pessoa ${i}`, cameraPub: pub() }),
      );
    const slots = (el: Element | null) => {
      const style = (el as HTMLElement).style;
      return Array.from({ length: 8 }, (_, i): [number, number] => [
        Number(style.getPropertyValue(`--c${i + 1}`)),
        Number(style.getPropertyValue(`--r${i + 1}`)),
      ]);
    };

    it('mosaico com 3 ou mais: grade de quadros com as candidatas da contagem', () => {
      const { rerender } = render(<Stage tiles={cams(4)} layout="mosaic" />);
      const grid = document.querySelector('[data-layout="mosaic"]')!;
      expect(grid).toHaveAttribute('data-slots');
      const four = slots(grid);
      // Candidatas válidas: linhas suficientes para as colunas; inclui 2x2 e 4x1.
      for (const [c, r] of four) expect(r).toBe(Math.ceil(4 / c));
      expect(four).toContainEqual([2, 2]);
      expect(four).toContainEqual([4, 1]);
      // Re-render com a mesma gente: nada muda (o tamanho da tela não entra na conta).
      rerender(<Stage tiles={cams(4)} layout="mosaic" />);
      expect(slots(document.querySelector('[data-layout="mosaic"]'))).toEqual(four);
      // Com 2, cada um no formato real da transmissão (sem a grade de quadros).
      rerender(<Stage tiles={cams(2)} layout="mosaic" />);
      expect(document.querySelector('[data-layout="mosaic"]')).not.toHaveAttribute('data-slots');
    });

    it('o cartão "Só ouvindo" conta como um quadro da grade', () => {
      const listeners = Array.from({ length: 25 }, (_, i) =>
        tile({ identity: `q${i}`, name: `Q${i}`, micOn: false }),
      );
      render(<Stage tiles={[...cams(3), ...listeners]} layout="mosaic" />);
      const grid = document.querySelector('[data-layout="mosaic"]')!;
      expect(screen.getByTestId('audience-count')).toBeInTheDocument();
      expect(grid.querySelector(':scope > .stage-audience-cell')).toBeInTheDocument();
      for (const [c, r] of slots(grid)) expect(r).toBe(Math.ceil(4 / c));
    });

    it('área grande do split e fixados também usam a grade de quadros', () => {
      const { unmount } = render(
        <Stage tiles={[...cams(3), tile({ identity: 'v', name: 'Voz' })]} layout="mosaic" />,
      );
      expect(document.querySelector('.stage-split-main')).toHaveAttribute('data-slots');
      unmount();
      render(
        <Stage
          tiles={[tile({ identity: 's', name: 'Sara', screenPub: pub() }), ...cams(3)]}
          pinnedIds={['s', 'cam:c0', 'cam:c1', 'cam:c2']}
          onPinnedChange={vi.fn()}
        />,
      );
      const grid = screen.getByTestId('pinned-grid');
      expect(grid).toHaveAttribute('data-slots');
      expect(grid.querySelectorAll(':scope > .stage-cell')).toHaveLength(4);
      expect(slots(grid)).toContainEqual([2, 2]);
    });
  });
});
