import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { VOICE_1, VOICE_2 } from '../fixtures/bot-fakes.js';
import { buildRoomsApp } from '../fixtures/rooms-fakes.js';

const ANA = '994000000000000001';
const BETO = '994000000000000002';
const CAIO = '994000000000000003';

describe('GET /public/now (números da tela de login e da LP)', () => {
  it('sem login: pessoas na voz das lives e salas de live abertas, só números', async () => {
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
    await ctx.live.handle({ userId: CAIO, oldChannelId: null, newChannelId: VOICE_2 });

    const res = await request(ctx.app).get('/api/v1/public/now');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { inVoice: 3, liveRooms: 2, ready: true } });
    expect(res.headers['cache-control']).toBe('public, max-age=15');
    // Nada que identifique alguém.
    const raw = JSON.stringify(res.body);
    for (const leak of [ANA, BETO, CAIO, 'Ana', VOICE_1, VOICE_2]) expect(raw).not.toContain(leak);
  });

  it('não conta o canal AFK', async () => {
    const ctx = buildRoomsApp();
    ctx.configureLives();
    ctx.gateway.afkChannel = VOICE_2;
    await ctx.live.handle({ userId: ANA, oldChannelId: null, newChannelId: VOICE_1 });
    await ctx.live.handle({ userId: BETO, oldChannelId: null, newChannelId: VOICE_2 });

    const res = await request(ctx.app).get('/api/v1/public/now');
    expect(res.body.data.inVoice).toBe(1);
  });

  it('guarda a resposta por 15 s: não consulta o Discord a cada visita', async () => {
    const ctx = buildRoomsApp();
    ctx.configureLives();
    await ctx.live.handle({ userId: ANA, oldChannelId: null, newChannelId: VOICE_1 });
    let lookups = 0;
    const listChannels = ctx.gateway.listChannels.bind(ctx.gateway);
    ctx.gateway.listChannels = async () => {
      lookups++;
      return listChannels();
    };

    expect((await request(ctx.app).get('/api/v1/public/now')).body.data.inVoice).toBe(1);
    await ctx.live.handle({ userId: BETO, oldChannelId: null, newChannelId: VOICE_1 });
    // Dentro dos 15 s: mesmo número, sem nova consulta.
    expect((await request(ctx.app).get('/api/v1/public/now')).body.data.inVoice).toBe(1);
    expect(lookups).toBe(1);

    ctx.clock.advance(15_000);
    expect((await request(ctx.app).get('/api/v1/public/now')).body.data.inVoice).toBe(2);
    expect(lookups).toBe(2);
  });

  it('bot iniciando: zeros com ready:false', async () => {
    const ctx = buildRoomsApp({ discordReady: () => false });
    await ctx.live.handle({ userId: ANA, oldChannelId: null, newChannelId: VOICE_1 });
    const res = await request(ctx.app).get('/api/v1/public/now');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ inVoice: 0, liveRooms: 0, ready: false });
  });

  it('sem calls configuradas: zero na voz', async () => {
    const ctx = buildRoomsApp();
    Object.assign(ctx.settings.settings, { liveCategoryId: null, liveChannelIds: [] });
    const res = await request(ctx.app).get('/api/v1/public/now');
    expect(res.body.data).toMatchObject({ inVoice: 0, ready: true });
  });
});
