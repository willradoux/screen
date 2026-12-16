import { expect, test, type Page } from '@playwright/test';
import { skipIntro } from './helpers';

/*
 * Quadros do palco sempre em 16:9 (câmeras sem "achatar"), em qualquer formato de tela, e a
 * grade sem oscilar ao redimensionar. Roda só com o site (laboratório do palco em /__lab, sem a
 * API):
 *
 *   npx vite --port 5199            (em apps/web)
 *   E2E_WEB=http://localhost:5199 npx playwright test e2e/stage-aspect.spec.ts --project=computador
 *
 * STAGE_SHOTS=<pasta> salva prints de alguns casos.
 */

const VIEWPORTS = [
  { w: 1920, h: 1080 },
  { w: 2560, h: 1080 },
  { w: 1366, h: 768 },
  { w: 1280, h: 1024 },
  { w: 390, h: 844 },
];

/** Cena do laboratório e o que esperar dela. */
const SCENES = [
  { id: 'cams2', q: 'scene=cams2&layout=mosaic', n: 2 },
  { id: 'cams3', q: 'scene=cams3&layout=mosaic', n: 3 },
  { id: 'tela+3 fixados', q: 'scene=screen-cams3&layout=mosaic&pin=all', n: 4 },
  { id: 'tela+3 mosaico', q: 'scene=screen-cams3&layout=mosaic', n: 1 },
  { id: '4 (uma em pé)', q: 'scene=cams-portrait&layout=mosaic', n: 4 },
  { id: 'cams6', q: 'scene=cams6&layout=mosaic', n: 6 },
  { id: 'split 4 cams + 2 áudio', q: 'scene=six&layout=mosaic', n: 4 },
  { id: 'cams9', q: 'scene=cams9&layout=mosaic', n: 9 },
  { id: 'cams16', q: 'scene=cams16&layout=mosaic', n: 16 },
  { id: 'cams25', q: 'scene=cams25&layout=mosaic', n: 25 },
  { id: '3 cams + Só ouvindo', q: 'scene=crowd-cams&layout=mosaic', n: 3 },
];

const SHOTS = process.env.STAGE_SHOTS;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Os quadros grandes (mosaico, área grande do split, fixados) e a caixa do palco. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const stage = document.querySelector('[data-testid="lab-screen"]')!;
    const big = [
      ...document.querySelectorAll(
        '.stage-mosaic > .stage-cell > .stage-tile, .stage-split-main > .stage-cell > .stage-tile, .stage-pinned > .stage-cell > .stage-tile',
      ),
    ];
    return {
      stage: box(stage),
      tiles: big.map((el) => ({
        ...box(el),
        portrait: el.hasAttribute('data-portrait'),
        fit: getComputedStyle(el.querySelector('video') ?? el).objectFit,
      })),
      audience: (() => {
        const a = document.querySelector('[data-testid="audience-count"]');
        return a ? box(a) : null;
      })(),
      // A "estrutura": em que fileira e em que posição está cada quadro.
      structure: big.map((el) => {
        const r = el.getBoundingClientRect();
        return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
      }),
    };
  });
}

const inside = (a: Box, s: Box) =>
  a.x >= s.x - 1 && a.y >= s.y - 1 && a.x + a.w <= s.x + s.w + 1 && a.y + a.h <= s.y + s.h + 1;

const results: string[] = [];

test.describe('quadros 16:9', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.w}x${vp.h}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      for (const scene of SCENES) {
        await page.goto(`/__lab?${scene.q}`);
        await page.locator('.stage-tile').first().waitFor();
        await skipIntro(page);
        const m = await measure(page);
        expect(m.tiles.length, scene.id).toBe(scene.n);
        const ratios = m.tiles.map((t) => t.w / t.h);
        results.push(
          `${vp.w}x${vp.h} | ${scene.id} | ${m.tiles.length} | ${Math.min(...ratios).toFixed(3)}–${Math.max(...ratios).toFixed(3)} | ${Math.round(m.tiles[0]!.w)}x${Math.round(m.tiles[0]!.h)}`,
        );
        for (const [i, t] of m.tiles.entries()) {
          expect(t.w / t.h, `${scene.id} quadro ${i}`).toBeGreaterThanOrEqual(1.7);
          expect(t.w / t.h, `${scene.id} quadro ${i}`).toBeLessThanOrEqual(1.85);
          expect(inside(t, m.stage), `${scene.id} quadro ${i} dentro do palco`).toBe(true);
          if (t.portrait) expect(t.fit).toBe('contain');
        }
        if (m.audience) expect(inside(m.audience, m.stage), 'Só ouvindo dentro').toBe(true);
        if (SHOTS) {
          // Espera a abertura (o bonequinho) sumir.
          await page.waitForTimeout(1200);
          await page.screenshot({
            path: `${SHOTS}/${vp.w}x${vp.h}-${scene.q.match(/scene=([\w-]+)/)![1]}${scene.q.includes('pin=all') ? '-fixados' : ''}.png`,
          });
        }
      }
    });
  }

  test('redimensionar várias vezes não muda a grade nem pisca', async ({ page }) => {
    for (const scene of ['scene=cams9&layout=mosaic', 'scene=screen-cams3&layout=mosaic&pin=all']) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto(`/__lab?${scene}`);
      await page.locator('.stage-tile').first().waitFor();
      await skipIntro(page);
      const before = (await measure(page)).structure;
      for (let i = 0; i < 12; i++) {
        await page.setViewportSize({
          width: 1200 + ((i * 337) % 1400),
          height: 700 + ((i * 131) % 400),
        });
        await page.waitForTimeout(30);
      }
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.waitForTimeout(100);
      // Parado: várias leituras seguidas iguais (nada oscilando) e iguais às de antes.
      const reads: string[][] = [];
      for (let i = 0; i < 6; i++) {
        reads.push((await measure(page)).structure);
        await page.waitForTimeout(80);
      }
      for (const r of reads) expect(r).toEqual(before);
    }
  });

  test.afterAll(() => {
    console.log(
      ['viewport | cena | quadros | proporção min–max | 1º quadro', ...results].join('\n'),
    );
  });
});
