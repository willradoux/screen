import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { CallInfo, Meeting, Room } from '../../shared/lib/types';
import { HomeHero, HomeTips } from '../../features/rooms/HomeHero';
import { ServerColumn } from './ServerColumn';

const call = (over: Partial<CallInfo>): CallInfo => ({
  id: 'c1',
  name: 'call-geral',
  members: [],
  roomId: null,
  mediaState: null,
  roomParticipants: null,
  ...over,
});

const person = (id: string, name: string) => ({ userId: id, displayName: name, avatarUrl: null });

describe('ServerColumn (coluna do servidor Acelera DEV)', () => {
  it('mostra as calls com quem está nelas; a call ao vivo é link para a sala', () => {
    render(
      <MemoryRouter>
        <ServerColumn
          calls={[
            call({ id: 'a', name: 'estudos' }),
            call({
              id: 'b',
              name: 'call-geral',
              roomId: 'ROOM1',
              members: [person('1', 'Will'), person('2', 'Beto')],
            }),
          ]}
          meetings={[]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('2 pessoas na voz agora')).toBeInTheDocument();
    const live = screen.getByRole('link', { name: /call-geral: ao vivo, 2 pessoas na voz/ });
    expect(live).toHaveAttribute('href', '/call/ROOM1');
    const list = screen.getByRole('list', { name: 'Na call-geral' });
    expect(within(list).getByText('Will')).toBeInTheDocument();
    expect(within(list).getByText('Beto')).toBeInTheDocument();
    // Call vazia aparece (é um canal do servidor), mas não é link.
    expect(screen.getByText('estudos')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /estudos/ })).not.toBeInTheDocument();
  });

  it('call com mais gente que os avatares recebidos: conta pelo memberCount (total real)', () => {
    render(
      <MemoryRouter>
        <ServerColumn
          calls={[
            call({ id: 'a', name: 'lotada', members: [person('1', 'Will')], memberCount: 42 }),
            call({ id: 'b', name: 'sem-total', members: [person('2', 'Beto')] }), // API antiga
          ]}
          meetings={[]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('43 pessoas na voz agora')).toBeInTheDocument();
    expect(screen.getByText('+41')).toBeInTheDocument(); // 42 menos o 1 avatar que veio
  });

  it('"Salas ativas" no topo: só calls com sala aberta, com quantos assistem no Screen e o link', () => {
    render(
      <MemoryRouter>
        <ServerColumn
          calls={[
            call({ id: 'a', name: 'estudos' }),
            call({
              id: 'b',
              name: 'call-geral',
              roomId: 'ROOM1',
              members: [person('1', 'Will')],
              roomParticipants: 3,
            }),
          ]}
          meetings={[]}
        />
      </MemoryRouter>,
    );
    const block = screen.getByRole('list', { name: 'Salas ativas' });
    expect(screen.getByText('Salas ativas · 1')).toBeInTheDocument();
    expect(within(block).getByText('3 assistindo')).toBeInTheDocument();
    expect(within(block).queryByText('estudos')).not.toBeInTheDocument();
    expect(
      within(block).getByRole('link', { name: /call-geral: 3 assistindo no Screen/ }),
    ).toHaveAttribute('href', '/call/ROOM1');
    // A lista de voz embaixo continua completa, na ordem recebida (a da API = a do Discord).
    expect(screen.getByText('Calls de voz')).toBeInTheDocument();
    const names = screen.getAllByText(/^(estudos|call-geral)$/).map((n) => n.textContent);
    expect(names).toEqual(['call-geral', 'estudos', 'call-geral']);
  });

  it('sem sala ativa o bloco "Salas ativas" não aparece', () => {
    render(
      <MemoryRouter>
        <ServerColumn calls={[call({ members: [person('1', 'Will')] })]} meetings={[]} />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Salas ativas/)).not.toBeInTheDocument();
  });

  it('mais de 5 pessoas: mostra 5 e o "+N"', () => {
    const many = Array.from({ length: 8 }, (_, i) => person(String(i), `P${i}`));
    render(
      <MemoryRouter>
        <ServerColumn calls={[call({ members: many })]} meetings={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('+3')).toBeInTheDocument();
    expect(screen.queryByText('P6')).not.toBeInTheDocument();
  });

  it('lista as próximas reuniões e avisa quando ninguém está na voz', () => {
    render(
      <MemoryRouter>
        <ServerColumn
          calls={[]}
          meetings={[{ id: 'm', title: 'Workshop', startsAt: '2026-12-04T23:22:00Z' } as Meeting]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Ninguém na voz agora')).toBeInTheDocument();
    expect(screen.queryByTestId('srv-skeleton')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Workshop/ })).toHaveAttribute('href', '/reunioes');
  });

  it('avisa que vai tentar de novo quando as calls não carregam', () => {
    const { rerender } = render(
      <MemoryRouter>
        <ServerColumn calls={null} meetings={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Carregando…')).toBeInTheDocument();
    // O esqueleto das calls segura o lugar na primeira carga (a coluna não pisca vazia).
    expect(screen.getByTestId('srv-skeleton')).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <ServerColumn calls={null} meetings={[]} failed />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Tentando de novo/)).toBeInTheDocument();
    expect(screen.queryByTestId('srv-skeleton')).not.toBeInTheDocument();
  });
});

describe('HomeHero (cabeçalho do início)', () => {
  it('mostra quantos estão na voz, as salas ao vivo e o atalho para entrar', () => {
    const rooms = [
      { id: 'R1', status: 'OPEN', title: 'Live - call-geral' },
      {
        id: 'R2',
        status: 'SCHEDULED',
        title: 'Workshop',
        startsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
      },
    ] as Room[];
    render(
      <MemoryRouter>
        <HomeHero rooms={rooms} calls={[call({ members: [person('1', 'Will')] })]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/pessoa na voz/)).toBeInTheDocument();
    expect(screen.getByText(/sala ao vivo/)).toBeInTheDocument();
    expect(screen.getByText('em 3 h')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Entrar em call-geral/ })).toHaveAttribute(
      'href',
      '/call/R1',
    );
  });

  it('sem live: o atalho leva às reuniões', () => {
    render(
      <MemoryRouter>
        <HomeHero rooms={[]} calls={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /Ver reuniões/ })).toHaveAttribute('href', '/reunioes');
  });

  it('dicas rápidas levam ao Guia', () => {
    render(
      <MemoryRouter>
        <HomeTips />
      </MemoryRouter>,
    );
    for (const link of screen.getAllByRole('link')) expect(link).toHaveAttribute('href', '/guia');
  });
});
