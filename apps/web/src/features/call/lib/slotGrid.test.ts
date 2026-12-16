import { describe, expect, it } from 'vitest';
import { SLOT_CANDIDATES, bestColumns, slotCandidates, slotVars, slotWidth } from './slotGrid';

describe('grade de quadros 16:9 (slotGrid)', () => {
  it('a melhor grade muda com o formato do palco, não só com a contagem', () => {
    // 4 quadros: palco 16:9 → 2x2; palco bem largo (32:9 baixo) → 4 numa fileira.
    expect(bestColumns(4, 1600, 900)).toBe(2);
    expect(bestColumns(4, 3200, 600)).toBe(4);
    // Celular em pé: uma coluna.
    expect(bestColumns(3, 360, 640)).toBe(1);
  });

  it('o CSS (maior das candidatas) chega no melhor quadro possível em qualquer formato', () => {
    for (let count = 2; count <= 40; count++) {
      const list = slotCandidates(count);
      expect(list.length).toBeLessThanOrEqual(SLOT_CANDIDATES);
      for (const [cols, rows] of list) expect(rows).toBe(Math.ceil(count / cols));
      for (const h of [400, 700, 1000]) {
        for (let a = 0.45; a <= 3.6; a *= 1.07) {
          const w = a * h;
          const ideal = slotWidth(count, bestColumns(count, w, h), w, h);
          const css = Math.max(...list.map(([cols]) => slotWidth(count, cols, w, h)));
          expect(css / ideal, `${count} quadros, palco ${a.toFixed(2)}`).toBeGreaterThan(0.97);
        }
      }
    }
  });

  it('variáveis: sempre as 8 candidatas e só pela contagem (mesma entrada, mesmo resultado)', () => {
    const vars = slotVars(4);
    expect(Object.keys(vars)).toHaveLength(SLOT_CANDIDATES * 2);
    expect(vars['--c1']).toBe(1);
    expect(Object.values(vars).every((v) => Number.isInteger(v) && v >= 1)).toBe(true);
    expect(slotVars(4)).toEqual(vars);
  });
});
