import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ADMIN_ROLE } from '../fixtures/fakes.js';
import { VOICE_1, VOICE_2 } from '../fixtures/bot-fakes.js';
import { buildRoomsApp, type RoomsCtx } from '../fixtures/rooms-fakes.js';

const ANA = '994000000000000001';
const BETO = '994000000000000002';

async function login(ctx: RoomsCtx, id: string, roles: string[] = []) {
  ctx.discord.addMember(id, { roles });
  const agent = request.agent(ctx.app);
  const start = await agent.get('/api/v1/auth/discord');
  const state = new URL(start.headers.location as string).searchParams.get('state');
  await agent.get('/api/v1/auth/discord/callback').query({ code: `code-${id}`, state });
  return agent;
}

describe('GET /calls (status das calls)', () => {
  it('lista as calls com live, quem está em cada uma e o estado da sessão', async () => {
    const ctx = buildRoomsApp();
    ctx.configureLives();
    ctx.gateway.profiles.set(ANA, {
      id: ANA,
      username: 'ana',
      displayName: 'Ana',
      avatarUrl: null,
    });
    await ctx.live.handle({ userId: ANA, oldChannelId: null, newChannelId: VOICE_1 });
    await ctx.live.handle({ userId: BETO, oldChannelId: null, newChannelId: VOICE_1 });

    const agent = await login(ctx, ANA);
    const first = await agent.get('/api/v1/calls');
    expect(first.body.data.find((c: { id: string }) => c.id === VOICE_1).roomParticipants).toBe(0); // 2 na voz do Discord, mas ninguém entrou na sala ainda
    await ctx.participations.open({
      roomId: first.body.data.find((c: { id: string }) => c.id === VOICE_1).roomId,
      userId: ANA,
      displayName: 'Ana',
      avatarUrl: null,
      role: 'MEMBER',
      at: ctx.clock.now(),
    });
    const res = await agent.get('/api/v1/calls');
    expect(res.status).toBe(200);
    const one = res.body.data.find((c: { id: string }) => c.id === VOICE_1);
    expect(one.members.map((m: { userId: string }) => m.userId).sort()).toEqual([ANA, BETO].sort());
    expect(one.members.find((m: { userId: string }) => m.userId === ANA).displayName).toBe('Ana');
    expect(one.roomId).toBeTruthy();
    expect(one.mediaState).toBe('IDLE');
    expect(one.roomParticipants).toBe(1); // a contagem é da sala, não da voz (que tem 2)
    const two = res.body.data.find((c: { id: string }) => c.id === VOICE_2);
    expect(two).toMatchObject({
      members: [],
      roomId: null,
      mediaState: null,
      roomParticipants: null,
    });
  });

  it('devolve as calls na ordem do Discord: categoria pela posição, canal pela posição (com ou sem gente)', async () => {
    const ctx = buildRoomsApp();
    ctx.gateway.channels.clear();
    const add = (
      id: string,
      kind: 'voice' | 'category',
      parentId: string | null,
      position: number,
    ) => ctx.gateway.addChannel({ id, name: `n${id}`, kind, parentId, position });
    add('900', 'category', null, 1); // categoria de baixo
    add('901', 'category', null, 0); // categoria de cima
    add('1', 'voice', '900', 1);
    add('2', 'voice', '900', 0);
    add('3', 'voice', '901', 1);
    add('4', 'voice', '901', 0);
    add('5', 'voice', null, 0); // sem categoria vem antes de tudo
    Object.assign(ctx.settings.settings, {
      liveCategoryId: null,
      liveChannelIds: ['1', '2', '3', '4', '5'],
    });
    // Quem tem gente não sobe na lista.
    await ctx.live.handle({ userId: ANA, oldChannelId: null, newChannelId: '1' });

    const res = await (await login(ctx, BETO)).get('/api/v1/calls');
    expect(res.body.data.map((c: { id: string }) => c.id)).toEqual(['5', '4', '3', '2', '1']);
  });

  it('call com mais de 30 pessoas: avatares cortados em 30, mas memberCount traz o total', async () => {
    const ctx = buildRoomsApp();
    ctx.configureLives();
    for (let i = 0; i < 35; i++) {
      const id = `99500000000000${String(i).padStart(4, '0')}`;
      await ctx.live.handle({ userId: id, oldChannelId: null, newChannelId: VOICE_1 });
    }
    const res = await (await login(ctx, ANA)).get('/api/v1/calls');
    const one = res.body.data.find((c: { id: string }) => c.id === VOICE_1);
    expect(one.members).toHaveLength(30);
    expect(one.memberCount).toBe(35);
    expect(res.body.data.find((c: { id: string }) => c.id === VOICE_2).memberCount).toBe(0);
  });

  it('o canal AFK do servidor não aparece, mesmo dentro da categoria de lives', async () => {
    const ctx = buildRoomsApp();
    ctx.configureLives();
    ctx.gateway.afkChannel = VOICE_2;
    const res = await (await login(ctx, ANA)).get('/api/v1/calls');
    const ids = res.body.data.map((c: { id: string }) => c.id);
    expect(ids).toContain(VOICE_1);
    expect(ids).not.toContain(VOICE_2);
  });

  it('sem calls configuradas: lista vazia; sem login: 401', async () => {
    const ctx = buildRoomsApp();
    Object.assign(ctx.settings.settings, { liveCategoryId: null, liveChannelIds: [] });
    expect((await (await login(ctx, ANA)).get('/api/v1/calls')).body.data).toEqual([]);
    expect((await request(ctx.app).get('/api/v1/calls')).status).toBe(401);
  });
});

describe('e-mail do OAuth', () => {
  it('é guardado no usuário e nunca aparece em /auth/me', async () => {
    const ctx = buildRoomsApp();
    ctx.discord.addMember(ANA);
    const original = ctx.discord.fetchMe.bind(ctx.discord);
    ctx.discord.fetchMe = async (t: string) => ({
      ...(await original(t)),
      email: 'ana@exemplo.com',
    });
    const agent = request.agent(ctx.app);
    const start = await agent.get('/api/v1/auth/discord');
    const state = new URL(start.headers.location as string).searchParams.get('state');
    await agent.get('/api/v1/auth/discord/callback').query({ code: `code-${ANA}`, state });

    expect(ctx.users.users.get(ANA)?.email).toBe('ana@exemplo.com');
    const me = await agent.get('/api/v1/auth/me');
    expect(JSON.stringify(me.body)).not.toContain('ana@exemplo.com');
  });

  it('o login pede o escopo email', async () => {
    const ctx = buildRoomsApp();
    expect(ADMIN_ROLE).toBeTruthy();
    const { createDiscordApi } = await import('../../src/modules/discord/discord-api.js');
    const url = createDiscordApi(ctx.env).buildAuthorizeUrl('s');
    expect(new URL(url).searchParams.get('scope')).toContain('email');
  });
});
