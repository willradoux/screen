/**
 * Grade de quadros 16:9 (mosaico, área grande do split e fixados) sem medir o palco.
 *
 * Cada quadro é sempre 16:9: o vídeo não é cortado em cima e embaixo (a câmera não "achata") e a
 * sobra do palco vira borda. Quantas colunas usar depende do formato do palco (num monitor bem
 * largo, mais quadros por fileira; num palco em pé, menos), mas o palco nunca é medido no JS:
 * aqui só listamos, pela contagem de quadros, as poucas grades (colunas x linhas) que podem ser
 * a melhor em algum formato de palco. O CSS calcula, com as unidades do container (cqw/cqh), o
 * tamanho do quadro em cada uma e fica com o maior (`max()`), e o flex quebra as fileiras.
 * O resultado daqui só muda quando muda a quantidade de quadros, nunca com o tamanho da tela.
 */

/** Proporção do quadro (largura / altura). */
export const SLOT_RATIO = 16 / 9;

/** Quantas grades candidatas o CSS compara (`--c1`..`--c8`, `--r1`..`--r8` em index.css). */
export const SLOT_CANDIDATES = 8;

/** Espaço entre os quadros (o mesmo `gap` do CSS). */
const GAP = 8;

/** Formatos de palco considerados (largura / altura): do celular em pé ao 32:9. */
const ASPECTS = Array.from({ length: 61 }, (_, i) => 0.4 * 10 ** (i / 60));
const HEIGHTS = [300, 600, 1000, 1400];

/** Largura do quadro com `cols` colunas num palco `w` x `h` (mesma conta do CSS). */
export function slotWidth(count: number, cols: number, w: number, h: number): number {
  const rows = Math.ceil(count / cols);
  const byWidth = (w - (cols - 1) * GAP) / cols;
  const byHeight = ((h - (rows - 1) * GAP) / rows) * SLOT_RATIO;
  return Math.min(byWidth, byHeight);
}

/** A melhor quantidade de colunas num palco `w` x `h` (empate fica com mais colunas). */
export function bestColumns(count: number, w: number, h: number): number {
  let best = 1;
  let bestWidth = -Infinity;
  for (let cols = 1; cols <= count; cols++) {
    const width = slotWidth(count, cols, w, h);
    if (width >= bestWidth - 1e-9) {
      best = cols;
      bestWidth = width;
    }
  }
  return best;
}

/**
 * As grades que podem ser a melhor para `count` quadros em algum formato de palco (no máximo
 * SLOT_CANDIDATES; sobrando, ficam as que ganham em mais formatos). Em ordem de colunas.
 */
export function slotCandidates(count: number): [cols: number, rows: number][] {
  const n = Math.max(1, count);
  const wins = new Map<number, number>();
  for (const h of HEIGHTS) {
    for (const a of ASPECTS) {
      const cols = bestColumns(n, a * h, h);
      wins.set(cols, (wins.get(cols) ?? 0) + 1);
    }
  }
  return [...wins.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, SLOT_CANDIDATES)
    .map(([cols]) => cols)
    .sort((a, b) => a - b)
    .map((cols) => [cols, Math.ceil(n / cols)]);
}

const cache = new Map<number, Record<string, number>>();

/** As variáveis CSS da grade: `--c1`..`--c8` e `--r1`..`--r8` (repete a última se sobrar). */
export function slotVars(count: number): Record<string, number> {
  const known = cache.get(count);
  if (known) return known;
  const list = slotCandidates(count);
  const vars: Record<string, number> = {};
  for (let i = 0; i < SLOT_CANDIDATES; i++) {
    const [cols, rows] = list[Math.min(i, list.length - 1)]!;
    vars[`--c${i + 1}`] = cols;
    vars[`--r${i + 1}`] = rows;
  }
  cache.set(count, vars);
  return vars;
}
