/**
 * Como o palco se organiza (sem medir nada na tela: só pelo que está acontecendo na sala).
 *
 * - `focus`: um (ou os fixados) grande e o resto numa faixa. É o Automático e o que vale quando
 *   alguém fixa câmeras ou telas.
 * - `split`: o Mosaico quando há tela compartilhada (ou câmeras e gente só no áudio): os vídeos
 *   ganham a área grande e as outras pessoas ficam numa coluna ao lado, em quadros compactos.
 *   Assim a tela não vira um quadradinho igual aos avatares (e não chega borrada: o LiveKit pede
 *   a camada do vídeo pelo tamanho do quadro).
 * - `mosaic`: tudo do mesmo tamanho, lado a lado.
 *
 * Nada aqui depende do tamanho medido do palco: o layout só muda quando muda quem está na sala,
 * quem liga a câmera ou compartilha a tela (nunca por causa do próprio conteúdo, que fazia a
 * grade piscar).
 */
export type StageLayout = 'auto' | 'mosaic';

/** O mínimo de uma peça do palco que o plano precisa saber. */
export interface PlanPiece {
  kind: 'screen' | 'person';
  key: string;
  tile: {
    identity: string;
    isLocal: boolean;
    isSpeaking: boolean;
    cameraPub?: unknown;
  };
}

export type StagePlan<P extends PlanPiece> =
  | { mode: 'focus'; mains: P[]; rest: P[] }
  | { mode: 'split'; mains: P[]; side: P[] }
  | { mode: 'mosaic'; mains: P[] };

/** Tem imagem: uma tela ou alguém com a câmera ligada. */
export const hasVideo = (p: PlanPiece): boolean => p.kind === 'screen' || Boolean(p.tile.cameraPub);

/** O destaque do automático: a tela; senão quem fala agora; senão quem falou por último. */
export function featuredPiece<P extends PlanPiece>(
  all: P[],
  lastSpeaker: string | null,
): P | undefined {
  return (
    all.find((p) => p.kind === 'screen') ??
    all.find((p) => p.kind === 'person' && p.tile.isSpeaking && !p.tile.isLocal) ??
    all.find((p) => p.kind === 'person' && p.tile.identity === lastSpeaker) ??
    all.find((p) => p.kind === 'person' && !p.tile.isLocal) ??
    all[0]
  );
}

export function planStage<P extends PlanPiece>(
  all: P[],
  { layout, pinned, lastSpeaker }: { layout: StageLayout; pinned: P[]; lastSpeaker: string | null },
): StagePlan<P> {
  const anyVideo = all.some(hasVideo);
  // Fixados vencem o layout: ficam em destaque, o resto na faixa.
  if (pinned.length > 0) {
    const shown = new Set(pinned);
    return { mode: 'focus', mains: pinned, rest: all.filter((p) => !shown.has(p)) };
  }
  // Automático: um grande e a faixa. Sem nenhum vídeo (todo mundo só no áudio) não há o que
  // destacar: um avatar gigante trocando a cada pessoa que fala só faz a tela pular; fica o
  // mosaico de avatares.
  if (layout === 'auto' && all.length > 1 && anyVideo) {
    const featured = featuredPiece(all, lastSpeaker);
    const mains = featured ? [featured] : [];
    return { mode: 'focus', mains, rest: all.filter((p) => p !== featured) };
  }
  // Mosaico: com tela, as telas ficam com a área grande; sem tela, as câmeras (se houver
  // também gente só no áudio). O resto vai para a coluna ao lado.
  const screens = all.filter((p) => p.kind === 'screen');
  const mains = screens.length > 0 ? screens : all.filter(hasVideo);
  // Na coluna, as câmeras primeiro e depois quem está só no áudio (os quadros compactos juntos).
  const others = all.filter((p) => !mains.includes(p));
  const side = [...others.filter(hasVideo), ...others.filter((p) => !hasVideo(p))];
  if (mains.length > 0 && side.length > 0) {
    return { mode: 'split', mains, side };
  }
  return { mode: 'mosaic', mains: all };
}
