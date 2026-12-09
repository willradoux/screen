/**
 * Tamanho dos quadros do mosaico: escolhe quantas colunas usar para que os quadros fiquem do
 * maior tamanho possível dentro da área do palco, sem esticar e sem passar da borda.
 *
 * O quadro pode ir de 4:3 a 16:9: uma câmera comum (16:9) perde no máximo um pouco dos lados.
 * Num palco em pé (celular, tablet em pé) vai até o quadrado: duas colunas de quadros quadrados
 * rendem mais (e mostram o rosto maior) que uma coluna de faixas finas.
 */
export type GridFit = {
  cols: number;
  rows: number;
  /** Tamanho de cada quadro, em px (já arredondado para baixo: a grade sempre cabe). */
  width: number;
  height: number;
};

export const TILE_RATIO = { min: 4 / 3, max: 16 / 9 };
export const TILE_RATIO_PORTRAIT = { min: 1, max: 16 / 9 };

export function bestGrid(
  width: number,
  height: number,
  count: number,
  gap = 8,
  ratio: { min: number; max: number } = height > width ? TILE_RATIO_PORTRAIT : TILE_RATIO,
): GridFit | null {
  if (count < 1 || width <= 0 || height <= 0) return null;
  let best: GridFit | null = null;
  let bestArea = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    // Mais colunas que o necessário só deixaria uma fileira vazia.
    if (cols > 1 && Math.ceil(count / (cols - 1)) === rows) continue;
    const cellW = (width - gap * (cols - 1)) / cols;
    const cellH = (height - gap * (rows - 1)) / rows;
    if (cellW <= 0 || cellH <= 0) continue;
    let w = cellW;
    let h = cellH;
    if (w / h > ratio.max) w = h * ratio.max;
    else if (w / h < ratio.min) h = w / ratio.min;
    // Empate (ou quase): fica com menos colunas, que deixa os quadros mais altos e legíveis.
    if (w * h > bestArea * 1.01) {
      bestArea = w * h;
      best = { cols, rows, width: Math.floor(w), height: Math.floor(h) };
    }
  }
  return best;
}
