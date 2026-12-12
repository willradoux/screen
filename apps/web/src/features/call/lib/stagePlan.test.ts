import { describe, expect, it } from 'vitest';
import { planStage, type PlanPiece } from './stagePlan';

const person = (id: string, extra: Partial<PlanPiece['tile']> = {}): PlanPiece => ({
  kind: 'person',
  key: `cam:${id}`,
  tile: { identity: id, isLocal: false, isSpeaking: false, ...extra },
});
const screen = (id: string): PlanPiece => ({
  kind: 'screen',
  key: `screen:${id}`,
  tile: { identity: id, isLocal: false, isSpeaking: false },
});
const cam = (id: string, extra: Partial<PlanPiece['tile']> = {}) =>
  person(id, { cameraPub: {}, ...extra });

const keys = (ps: PlanPiece[]) => ps.map((p) => p.key);
const base = { pinned: [] as PlanPiece[], lastSpeaker: null };

describe('planStage', () => {
  // A live do print: a tela do Mauro e 5 pessoas sem câmera, no mosaico.
  const live = [screen('m'), person('m'), person('a'), person('b'), person('c'), person('d')];

  it('mosaico com tela: a tela fica com a área grande e as pessoas na coluna ao lado', () => {
    const plan = planStage(live, { ...base, layout: 'mosaic' });
    expect(plan.mode).toBe('split');
    if (plan.mode !== 'split') return;
    expect(keys(plan.mains)).toEqual(['screen:m']);
    expect(plan.side).toHaveLength(5);
  });

  it('automático com tela: a tela em destaque, o resto na faixa', () => {
    const plan = planStage(live, { ...base, layout: 'auto' });
    expect(plan.mode).toBe('focus');
    if (plan.mode !== 'focus') return;
    expect(keys(plan.mains)).toEqual(['screen:m']);
    expect(plan.rest).toHaveLength(5);
  });

  it('automático sem nenhum vídeo: mosaico de avatares (sem avatar gigante trocando)', () => {
    const voices = [person('a', { isSpeaking: true }), person('b'), person('c')];
    expect(planStage(voices, { ...base, layout: 'auto' }).mode).toBe('mosaic');
  });

  it('automático sem tela: quem fala fica grande (se houver vídeo no palco)', () => {
    const plan = planStage([cam('a'), cam('b', { isSpeaking: true }), person('c')], {
      ...base,
      layout: 'auto',
    });
    expect(plan.mode).toBe('focus');
    if (plan.mode === 'focus') expect(keys(plan.mains)).toEqual(['cam:b']);
  });

  it('mosaico com câmeras e gente só no áudio: câmeras grandes, áudio na coluna', () => {
    const plan = planStage([person('a'), cam('b'), person('c'), cam('d')], {
      ...base,
      layout: 'mosaic',
    });
    expect(plan.mode).toBe('split');
    if (plan.mode !== 'split') return;
    expect(keys(plan.mains)).toEqual(['cam:b', 'cam:d']);
    expect(keys(plan.side)).toEqual(['cam:a', 'cam:c']);
  });

  it('na coluna, as câmeras vêm antes de quem está só no áudio', () => {
    const plan = planStage([screen('s'), person('s'), cam('a'), person('b'), cam('c')], {
      ...base,
      layout: 'mosaic',
    });
    if (plan.mode !== 'split') throw new Error(plan.mode);
    expect(keys(plan.side)).toEqual(['cam:a', 'cam:c', 'cam:s', 'cam:b']);
  });

  it('mosaico só de câmeras ou só de áudio: grade de sempre', () => {
    expect(planStage([cam('a'), cam('b'), cam('c')], { ...base, layout: 'mosaic' }).mode).toBe(
      'mosaic',
    );
    expect(planStage([person('a'), person('b')], { ...base, layout: 'mosaic' }).mode).toBe(
      'mosaic',
    );
  });

  it('fixados vencem o layout', () => {
    const pinned = [live[2]!];
    const plan = planStage(live, { ...base, pinned, layout: 'mosaic' });
    expect(plan.mode).toBe('focus');
    if (plan.mode === 'focus') expect(plan.mains).toEqual(pinned);
  });

  it('só depende de quem está na sala: o mesmo palco dá sempre o mesmo plano', () => {
    // Nada de medida da tela entra aqui; entrar mais gente só aumenta a coluna.
    const a = planStage(live, { ...base, layout: 'mosaic' });
    const b = planStage([...live, person('e')], { ...base, layout: 'mosaic' });
    expect(a.mode).toBe(b.mode);
    if (a.mode === 'split' && b.mode === 'split') {
      expect(keys(a.mains)).toEqual(keys(b.mains));
      expect(b.side).toHaveLength(a.side.length + 1);
    }
  });
});
