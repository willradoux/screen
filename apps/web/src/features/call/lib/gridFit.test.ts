import { describe, expect, it } from 'vitest';
import { bestGrid } from './gridFit';

/** A grade inteira (quadros + espaços) cabe na área. */
function fits(w: number, h: number, n: number) {
  const fit = bestGrid(w, h, n)!;
  expect(fit.cols * fit.width + (fit.cols - 1) * 8).toBeLessThanOrEqual(w);
  expect(fit.rows * fit.height + (fit.rows - 1) * 8).toBeLessThanOrEqual(h);
  expect(fit.cols * fit.rows).toBeGreaterThanOrEqual(n);
  return fit;
}

describe('bestGrid', () => {
  it('sem pessoas ou sem área, não calcula nada', () => {
    expect(bestGrid(0, 500, 3)).toBeNull();
    expect(bestGrid(800, 500, 0)).toBeNull();
  });

  it('no computador: 3 e 4 em duas colunas, 6 e 9 em três, sempre cabendo', () => {
    expect(fits(1400, 800, 3).cols).toBe(2);
    expect(fits(1400, 800, 4).cols).toBe(2);
    expect(fits(1400, 800, 6).cols).toBe(3);
    expect(fits(1400, 800, 9).cols).toBe(3);
  });

  it('o quadro nunca é mais largo que 16:9 nem mais estreito que 4:3 (palco deitado)', () => {
    for (const n of [1, 2, 3, 4, 6, 9, 12]) {
      const { width, height } = fits(1400, 800, n);
      expect(width / height).toBeLessThanOrEqual(16 / 9 + 0.01);
      expect(width / height).toBeGreaterThanOrEqual(4 / 3 - 0.01);
    }
  });

  it('celular em pé: empilha até 3 ou 4 e passa para 2 colunas depois', () => {
    expect(fits(360, 640, 2).cols).toBe(1);
    expect(fits(360, 640, 3).cols).toBe(1);
    expect(fits(360, 640, 6).cols).toBe(2);
    expect(fits(360, 640, 9).cols).toBe(2);
    // Em pé o quadro pode ir até o quadrado, nunca mais alto que largo.
    const { width, height } = fits(360, 640, 6);
    expect(width / height).toBeGreaterThanOrEqual(1 - 0.01);
  });

  it('com o mesmo espaço, prefere menos colunas (quadros mais altos)', () => {
    // 1 câmera ocupa a área toda, na proporção 16:9.
    expect(fits(1600, 900, 1)).toEqual({ cols: 1, rows: 1, width: 1600, height: 900 });
  });
});
