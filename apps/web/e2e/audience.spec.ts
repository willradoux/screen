import { expect, test, type Locator } from '@playwright/test';
import { skipIntro } from './helpers';

/*
 * Cartão "Só ouvindo: N pessoas" no celular (390×844): o texto não pode estourar nem ser cortado.
 * Usa só o laboratório do palco (/__lab, modo dev): não precisa da API nem de login, basta o
 * `npm run dev -w apps/web`.
 */
test.use({ viewport: { width: 390, height: 844 } });

/** Quanto o conteúdo passa da largura visível (0 ou menos: cabe). */
const overflowX = (el: Locator) => el.evaluate((n) => n.scrollWidth - n.clientWidth);

const SCENES = [
  // Sala grande: uma câmera e 40 ouvindo (palco em mosaico, card numa célula).
  { scene: 'crowd', layout: 'mosaic' },
  { scene: 'crowd', layout: 'auto' },
  // Três câmeras e 25 ouvindo, dentro da moldura da call (?room).
  { scene: 'crowd-cams', layout: 'mosaic', room: true },
  { scene: 'crowd-cams', layout: 'auto', room: true },
];

for (const { scene, layout, room } of SCENES) {
  test(`card "Só ouvindo" cabe no celular: ${scene} / ${layout}${room ? ' / na call' : ''}`, async ({
    page,
  }, info) => {
    // O viewport é fixo aqui: rodar nos dois projetos seria o mesmo teste duas vezes.
    test.skip(info.project.name !== 'celular', 'só no projeto celular');
    await page.goto(`/__lab?scene=${scene}&layout=${layout}${room ? '&room' : ''}`);
    await skipIntro(page);

    const card = page.getByTestId('audience-count');
    await expect(card).toBeVisible();
    await expect(card).toContainText(/Só ouvindo:\s*\d+ pessoas/);

    // Nem o cartão, nem o texto, nem o número passam da própria largura.
    expect(await overflowX(card)).toBeLessThanOrEqual(0);
    for (const part of ['.stage-audience-text', '.stage-audience-count']) {
      const el = card.locator(part);
      if (await el.isVisible()) expect(await overflowX(el)).toBeLessThanOrEqual(0);
    }
    // E o cartão inteiro fica dentro da tela.
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390 + 0.5);
  });
}
