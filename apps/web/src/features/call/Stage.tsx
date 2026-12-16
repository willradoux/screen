import {
  Track,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type TrackPublication,
  type VideoQuality,
} from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { Avatar, Spinner } from '../../shared/ui/ui';
import { usePersonTint } from '../../shared/lib/personColor';
import { effectiveVolume, useAudioPrefs, type AudioSource } from './lib/audioPrefs';
import { cameraQualityFor, screenQualityFor } from './lib/bigRoom';
import { POSITION_CLASS, aspectRatioNumber, useVideoPrefs } from './lib/videoPrefs';
import { hasVideo, planStage, type StageLayout } from './lib/stagePlan';
import { slotVars } from './lib/slotGrid';
import { ROLE_LABEL } from '../../shared/lib/moderation-rules';
import { screenSharers, type Tile } from './useParticipants';
import { ZoomPan } from './ZoomPan';
import { PersonMenu, type PersonMenuAction } from './PersonMenu';
import { useAppFocused } from './useAppFocused';
import {
  cameraPin,
  personKey,
  pinKey,
  screenKey,
  screenPin,
  togglePin,
  transitionName,
  withPinTransition,
} from './pin';

function Video({
  pub,
  mirror = false,
  fit = 'cover',
  label,
  onNaturalAspect,
  quality,
  frozen = false,
  waiting,
}: {
  pub: TrackPublication;
  /** Salas grandes: pede uma camada de qualidade menor (menos banda no servidor). */
  quality?: VideoQuality | undefined;
  mirror?: boolean;
  fit?: 'cover' | 'contain';
  label: string;
  /** Formato real da transmissão (largura/altura); muda se a pessoa deitar o celular. */
  onNaturalAspect?: (ratio: number) => void;
  /** Congela no último quadro (a prévia da própria tela enquanto a pessoa está no Screen). */
  frozen?: boolean;
  /** O que aparece até chegar o primeiro quadro (sem isso o quadro fica preto um instante). */
  waiting?: React.ReactNode;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const track = pub.track;
  const prefs = useVideoPrefs();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (quality !== undefined && 'setVideoQuality' in pub) {
      (pub as RemoteTrackPublication).setVideoQuality(quality);
    }
  }, [pub, track, quality]);

  useEffect(() => {
    const el = ref.current;
    if (!track || !el) return;
    track.attach(el);
    const onData = () => setReady(true);
    setReady(el.readyState >= 2);
    el.addEventListener('loadeddata', onData);
    const report = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        onNaturalAspect?.(el.videoWidth / el.videoHeight);
      }
    };
    el.addEventListener('loadedmetadata', report);
    el.addEventListener('resize', report);
    report();
    return () => {
      el.removeEventListener('loadeddata', onData);
      el.removeEventListener('loadedmetadata', report);
      el.removeEventListener('resize', report);
      track.detach(el);
    };
  }, [track, onNaturalAspect]);

  // Congelar: pausa no quadro atual (se ainda não chegou nenhum, espera o primeiro e pausa).
  useEffect(() => {
    const el = ref.current;
    if (!track || !el) return;
    if (!frozen) {
      // Alguns navegadores (e o ambiente de teste) não devolvem promessa aqui.
      const playing = el.paused ? (el.play() as Promise<void> | undefined) : undefined;
      playing?.catch?.(() => undefined);
      return;
    }
    const hold = () => el.pause();
    if (el.readyState >= 2) hold();
    else el.addEventListener('loadeddata', hold, { once: true });
    return () => el.removeEventListener('loadeddata', hold);
  }, [track, frozen]);

  return (
    <>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted // o áudio é tocado à parte (RemoteAudio); aqui só a imagem
        aria-label={label}
        className={`h-full w-full ${fit === 'contain' ? 'object-contain' : `object-cover ${POSITION_CLASS[prefs.position]}`} ${mirror ? '-scale-x-100' : ''}`}
      />
      {!ready && waiting && (
        <div className="stage-video-wait" data-testid="video-waiting">
          {waiting}
        </div>
      )}
    </>
  );
}

/** Variáveis do quadro: a proporção real (número) que o CSS usa para caber sem faixas. */
const fitStyle = (ratio: number) => ({ '--ar': ratio }) as React.CSSProperties;

/**
 * Botão de fixar no canto do vídeo: aparece ao passar o mouse ou com o foco do teclado; quando
 * fixado, fica sempre à vista.
 */
function PinButton({
  name,
  value,
  pinned,
  onPin,
}: {
  /** Como o leitor de tela chama o que é fixado ("Beto" ou "tela de Beto"). */
  name: string;
  /** O valor fixado (ver room/pin.ts). */
  value: string;
  pinned: boolean;
  onPin: (value: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPin(value)}
      aria-pressed={pinned}
      aria-label={`${pinned ? 'Desafixar' : 'Fixar'} ${name}`}
      title={pinned ? 'Desafixar' : 'Fixar em destaque'}
      className="stage-pin"
      data-pinned={pinned || undefined}
    >
      <Icon name={pinned ? 'keep_off' : 'keep'} size="1rem" />
    </button>
  );
}

/**
 * No toque não existe "passar o mouse": tocar no vídeo mostra o botão de fixar por 3 s.
 * Devolve as props para o quadro (`data-reveal` e o toque).
 */
function useTouchReveal() {
  const [reveal, setReveal] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    'data-reveal': reveal || undefined,
    onPointerUp: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      setReveal(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setReveal(false), 3000);
    },
  };
}

interface TileExtras {
  pinned?: boolean;
  onPin?: (identity: string) => void;
  quality?: VideoQuality | undefined;
  /** Maximizar: este vídeo ocupa a área da chamada inteira. */
  onMaximize?: () => void;
  /** Tela cheia: este vídeo ocupa o monitor. */
  onFullscreen?: () => void;
  maximized?: boolean;
}

/**
 * Botões no canto do vídeo, sempre numa fileira (um nunca fica por cima do outro): maximizar
 * (ocupa a área da chamada), tela cheia (ocupa o monitor) e fixar.
 */
function TileTools({
  name,
  onMaximize,
  onFullscreen,
  pin,
  onMenu,
}: {
  name: string;
  onMaximize?: (() => void) | undefined;
  onFullscreen?: (() => void) | undefined;
  pin?: { value: string; pinned: boolean; onPin: (value: string) => void } | undefined;
  /** Abre o menu da pessoa (volume, mudo só para você...). */
  onMenu?: ((e: React.MouseEvent<HTMLButtonElement>) => void) | undefined;
}) {
  if (!onMaximize && !onFullscreen && !pin && !onMenu) return null;
  return (
    <div className="tile-tools">
      {onMenu && (
        <button
          type="button"
          onClick={onMenu}
          aria-label={`Opções de ${name}`}
          aria-haspopup="dialog"
          title="Opções"
          className="stage-max-btn"
        >
          <Icon name="more_horiz" size="1.05rem" />
        </button>
      )}
      {onMaximize && (
        <button
          type="button"
          onClick={onMaximize}
          aria-label={`Maximizar ${name}`}
          title="Maximizar"
          className="stage-max-btn"
        >
          <Icon name="open_in_full" size="0.95rem" />
        </button>
      )}
      {onFullscreen && (
        <button
          type="button"
          onClick={onFullscreen}
          aria-label={`Tela cheia: ${name}`}
          title="Tela cheia"
          className="stage-max-btn"
        >
          <Icon name="fullscreen" size="1.05rem" />
        </button>
      )}
      {pin && <PinButton name={name} value={pin.value} pinned={pin.pinned} onPin={pin.onPin} />}
    </div>
  );
}

/** "Ana Souza" vira "Ana" (nome de uma palavra só fica igual). */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function PersonTile({
  tile,
  size = 'normal',
  compact = false,
  pinned = false,
  onPin,
  quality,
  onMaximize,
  onFullscreen,
}: { tile: Tile; size?: 'normal' | 'small'; compact?: boolean } & TileExtras) {
  const prefs = useVideoPrefs();
  const [natural, setNatural] = useState<number | null>(null);
  const ratio = aspectRatioNumber(prefs.shape, tile.cameraPub ? natural : null);
  const reveal = useTouchReveal();
  // Sem câmera, a miniatura fica tingida com a cor da foto da pessoa (estilo Discord).
  const tint = usePersonTint(tile.name, tile.avatarUrl);
  const first = firstName(tile.name);
  // Menu da pessoa (como no Discord): clicar no quadro de alguém (ou o botão direito) abre ali.
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const hasMenu = !tile.isLocal;
  const figureRef = useRef<HTMLElement>(null);
  const openMenu = (e: React.MouseEvent) => {
    if (!hasMenu) return;
    // O menu é um portal: o clique dentro dele sobe pelo React até o quadro e não conta.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    e.preventDefault();
    const at = { x: e.clientX, y: e.clientY };
    // Clique alterna (abre/fecha); botão direito sempre abre onde clicou.
    setMenuAt((m) => (e.type === 'click' && m ? null : at));
  };
  const actions: PersonMenuAction[] = [];
  if (onPin)
    actions.push({
      icon: pinned ? 'keep_off' : 'keep',
      label: pinned ? 'Desafixar' : 'Fixar em destaque',
      onSelect: () => onPin(cameraPin(tile.identity)),
    });
  if (onMaximize) actions.push({ icon: 'open_in_full', label: 'Maximizar', onSelect: onMaximize });
  if (onFullscreen)
    actions.push({ icon: 'fullscreen', label: 'Tela cheia', onSelect: onFullscreen });
  return (
    <figure
      ref={figureRef}
      {...(onPin ? reveal : {})}
      onClick={openMenu}
      onContextMenu={openMenu}
      data-menu={hasMenu || undefined}
      data-testid="tile"
      data-speaking={tile.isSpeaking || undefined}
      data-voice-id={tile.identity}
      data-size={size}
      data-compact={compact || undefined}
      // Câmera de celular em pé: nos quadros 16:9 ela aparece inteira (não vira uma faixa).
      data-portrait={(Boolean(tile.cameraPub) && natural !== null && natural < 1) || undefined}
      style={{ ...fitStyle(ratio), ...tint }}
      className={`stage-tile ${tile.cameraPub ? '' : 'stage-tile-empty'} ${
        tile.isSpeaking ? 'speaking-glow' : ''
      }`}
    >
      {tile.cameraPub ? (
        <Video
          pub={tile.cameraPub}
          // O espelho (se escolhido) já vem no próprio vídeo enviado: a prévia mostra igual.
          mirror={false}
          fit={prefs.fit}
          label={`Câmera de ${tile.name}`}
          onNaturalAspect={setNatural}
          quality={quality}
          waiting={
            <Avatar name={tile.name} url={tile.avatarUrl} size={size === 'small' ? 'md' : 'lg'} />
          }
        />
      ) : (
        <div className="flex h-full items-center justify-center">
          {/* Anel verde que "respira" em volta do avatar enquanto a pessoa fala. */}
          <span className="speak-avatar">
            <span aria-hidden="true" className="speak-ring" />
            <span aria-hidden="true" className="speak-ring speak-ring-2" />
            <Avatar name={tile.name} url={tile.avatarUrl} size={size === 'small' ? 'md' : 'lg'} />
          </span>
        </div>
      )}
      <TileTools
        name={tile.name}
        onMaximize={onMaximize}
        onFullscreen={onFullscreen}
        pin={onPin && { value: cameraPin(tile.identity), pinned, onPin }}
        onMenu={
          hasMenu
            ? (e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenuAt({ x: r.left, y: r.bottom + 6 });
              }
            : undefined
        }
      />
      {menuAt && (
        <PersonMenu
          at={menuAt}
          name={tile.name}
          avatarUrl={tile.avatarUrl}
          role={tile.role !== 'MEMBER' ? ROLE_LABEL[tile.role] : undefined}
          identity={tile.identity}
          actions={actions}
          onClose={closeMenu}
          toggleRef={figureRef}
        />
      )}
      <figcaption className="stage-caption">
        {/* Quadro estreito (miniatura no celular): o CSS mostra só o primeiro nome. */}
        <span className="truncate font-medium text-white" title={tile.name}>
          {first !== tile.name || tile.isLocal ? (
            <>
              <span className="stage-name-full">
                {tile.name}
                {tile.isLocal && ' (você)'}
              </span>
              <span className="stage-name-first">{first}</span>
            </>
          ) : (
            tile.name
          )}
        </span>
        {tile.role !== 'MEMBER' && size !== 'small' && (
          <span className="rounded-full bg-white/15 px-1.5 text-[10px] font-semibold text-white">
            {ROLE_LABEL[tile.role]}
          </span>
        )}
        <span
          data-mic={tile.micOn ? 'on' : 'off'}
          className={`stage-mic ml-auto ${tile.micOn ? 'text-emerald-300' : 'text-red-300'}`}
          title={tile.micOn ? 'Microfone ligado' : 'Microfone desligado'}
        >
          {/* Falando: o ícone vira três barrinhas que seguem o volume (o CSS troca na hora). */}
          <span aria-hidden="true" className="speak-mic">
            <Icon name={tile.micOn ? 'mic' : 'mic_off'} size="1.05rem" />
          </span>
          {tile.micOn && (
            <span aria-hidden="true" className="speak-bars">
              <span />
              <span />
              <span />
            </span>
          )}
          <span className="sr-only">
            {tile.micOn ? 'Microfone ligado' : 'Microfone desligado'}
            {tile.isSpeaking && ', falando'}
          </span>
        </span>
      </figcaption>
    </figure>
  );
}

/** Nome da peça de tela: "tela de Ana" ou, se for a câmera do celular, "transmissão de Ana". */
const screenName = (t: Tile) =>
  t.cameraBroadcast ? `transmissão de ${t.name}` : `tela de ${t.name}`;

function ScreenTile({
  tile,
  pinned = false,
  onPin,
  quality,
  onMaximize,
  onFullscreen,
}: { tile: Tile } & TileExtras) {
  const [natural, setNatural] = useState<number | null>(null);
  // A sua própria tela aparece como no Discord/Teams: enquanto você está no Screen ela fica
  // congelada (mostrar o que você compartilha dentro do que você compartilha vira o "espelho
  // infinito" e trava); quando você vai para outra janela, ela volta a andar.
  const focused = useAppFocused();
  const reveal = useTouchReveal();
  if (!tile.screenPub) return null;
  // "Transmitir com a câmera" (celular): ocupa o lugar da tela, mas é câmera. A prévia não congela
  // (não tem espelho infinito) e o nome diz "Transmissão de".
  const camera = Boolean(tile.cameraBroadcast);
  const title = camera ? `Transmissão de ${tile.name}` : `Tela de ${tile.name}`;
  const lower = screenName(tile);
  const frozen = focused && !camera;
  return (
    <figure
      {...(onPin ? reveal : {})}
      data-testid="screen-tile"
      data-camera={camera || undefined}
      style={fitStyle(natural ?? 16 / 9)}
      className="stage-tile stage-tile-screen"
      data-own={tile.isLocal || undefined}
    >
      {tile.isLocal ? (
        <>
          <Video
            pub={tile.screenPub}
            fit="contain"
            label={camera ? 'A sua transmissão (prévia)' : 'A sua tela (prévia)'}
            onNaturalAspect={setNatural}
            frozen={frozen}
          />
          {frozen && (
            <p className="own-screen-paused" role="status">
              <Icon name="screen_share" size="0.95rem" />
              Prévia pausada enquanto você está no Screen
            </p>
          )}
        </>
      ) : (
        // Quem assiste pode dar zoom na tela dos outros (só na própria tela).
        <ZoomPan name={lower}>
          <Video
            pub={tile.screenPub}
            fit="contain"
            label={title}
            onNaturalAspect={setNatural}
            quality={quality}
            waiting={<Spinner label={`Carregando a ${lower}`} />}
          />
        </ZoomPan>
      )}
      {/* Maximizar ou tela cheia da própria tela não existe (seria o espelho infinito). */}
      <TileTools
        name={lower}
        onMaximize={tile.isLocal ? undefined : onMaximize}
        onFullscreen={tile.isLocal ? undefined : onFullscreen}
        pin={onPin && { value: screenPin(tile.identity), pinned, onPin }}
      />
      <figcaption className="stage-screen-label absolute left-2.5 top-2.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white">
        {title}
        {tile.isLocal && ' (você)'}
      </figcaption>
    </figure>
  );
}

/**
 * Como organizar o palco (as regras ficam em lib/stagePlan.ts):
 * - `auto`: um grande e o resto numa faixa. O grande é a tela compartilhada (prioridade) ou
 *   quem está falando (fica até outra pessoa falar). Sem nenhum vídeo, o mosaico de avatares.
 * - `mosaic`: tudo lado a lado, preenchendo a tela. Com tela compartilhada, a tela fica com a
 *   área grande e as pessoas numa coluna ao lado.
 *
 * Fixar (câmeras e telas, quantas quiser) vence os dois: os fixados ficam em destaque, todos do
 * mesmo tamanho, numa grade que se ajusta sozinha; o resto vai para a faixa.
 * Em todos, cada vídeo tem o quadro no formato real da transmissão (largo, quadrado ou em pé)
 * e cresce até onde couber, sem faixas pretas.
 */
export type { StageLayout };

export const STAGE_LAYOUTS: { value: StageLayout; label: string }[] = [
  { value: 'auto', label: 'Automático' },
  { value: 'mosaic', label: 'Mosaico' },
];

/** Uma peça do palco: a tela de alguém ou a câmera de alguém. */
type Piece = { kind: 'screen' | 'person'; tile: Tile; key: string };

function pieces(tiles: Tile[]): Piece[] {
  const screens = screenSharers(tiles).map((t) => ({
    kind: 'screen' as const,
    tile: t,
    key: screenKey(t.identity),
  }));
  const people = tiles.map((t) => ({
    kind: 'person' as const,
    tile: t,
    key: personKey(t.identity),
  }));
  return [...screens, ...people];
}

interface StageExtras {
  /** Chaves das peças fixadas. */
  pinnedKeys: ReadonlySet<string>;
  onPin?: (value: string) => void;
  /** Peça maximizada (chave) e como abrir. Sem `onMaximize`: sem botões. */
  maxKey?: string | null;
  onMaximize?: (key: string) => void;
  onFullscreen?: (key: string) => void;
  cameraQuality: VideoQuality | undefined;
  screenQuality: VideoQuality | undefined;
}

function PieceView({
  piece,
  small = false,
  compact = false,
  extras,
}: {
  piece: Piece;
  small?: boolean;
  /** Quadro compacto (avatar e nome numa linha): quem está só no áudio ao lado de um vídeo. */
  compact?: boolean;
  extras: StageExtras;
}) {
  const pinned = extras.pinnedKeys.has(piece.key);
  return piece.kind === 'screen' ? (
    <ScreenTile
      tile={piece.tile}
      pinned={pinned}
      onPin={extras.onPin}
      quality={extras.screenQuality}
      {...(extras.onMaximize && { onMaximize: () => extras.onMaximize!(piece.key) })}
      {...(extras.onFullscreen && { onFullscreen: () => extras.onFullscreen!(piece.key) })}
    />
  ) : (
    <PersonTile
      tile={piece.tile}
      size={small || compact ? 'small' : 'normal'}
      compact={compact}
      pinned={pinned}
      onPin={extras.onPin}
      quality={extras.cameraQuality}
      // No quadro compacto (só áudio) maximizar não mostraria nada além do avatar.
      {...(extras.onMaximize && !compact && { onMaximize: () => extras.onMaximize!(piece.key) })}
      {...(extras.onFullscreen &&
        !compact && { onFullscreen: () => extras.onFullscreen!(piece.key) })}
    />
  );
}

/**
 * Os fixados, na ordem em que foram fixados: a câmera (cam:) ou a tela da pessoa, se ela
 * compartilha; senão a câmera. Quem saiu da sala não conta.
 */
function pinnedPieces(all: Piece[], pinnedIds: readonly string[]): Piece[] {
  const byKey = new Map(all.map((p) => [p.key, p]));
  const isSharing = (identity: string) => byKey.has(screenKey(identity));
  const found = new Set<Piece>();
  for (const pin of pinnedIds) {
    const piece = byKey.get(pinKey(pin, isSharing));
    if (piece) found.add(piece);
  }
  return [...found];
}

/** Colunas do mosaico: o mais perto de um quadrado (1, 2, 2, 2, 3, 3, ...). */
const columnsFor = (count: number) => Math.max(1, Math.ceil(Math.sqrt(count)));

// Quem só ouve aparece como avatar (sem vídeo, leve): numa sala comum, todo mundo aparece.
// Só numa sala cheia (live grande) quem não transmite vira o número "Só ouvindo: N".
const CROWD = 24;

const isActive = (t: Tile) =>
  t.isLocal || t.isSpeaking || t.micOn || Boolean(t.cameraPub) || Boolean(t.screenPub);

/**
 * O palco. Com o palco ligado (modo palestra) só aparece quem foi colocado nele e a plateia vira
 * um número; salas grandes mostram só quem está transmitindo ou falando. Qualquer pessoa pode
 * fixar câmeras e telas (quantas quiser) para vê-las em destaque.
 */
export function Stage({
  tiles,
  layout = 'auto',
  lectureMode = false,
  onStageSelf,
  pinnedIds: controlledPins,
  onPinnedChange,
}: {
  tiles: Tile[];
  layout?: StageLayout;
  /** Fixados, quando quem usa o palco controla isso (a sala precisa saber para assinar o vídeo certo). */
  pinnedIds?: readonly string[];
  onPinnedChange?: (pins: string[]) => void;
  lectureMode?: boolean;
  /** Admin: sobe a si mesmo ao palco (aparece no palco vazio). */
  onStageSelf?: () => void;
}) {
  const [innerPins, setInnerPins] = useState<readonly string[]>([]);
  const pinnedIds = onPinnedChange ? (controlledPins ?? []) : innerPins;
  const setPinned = onPinnedChange ?? setInnerPins;
  // Quem falou por último continua grande no automático até outra pessoa falar.
  const lastSpeaker = useRef<string | null>(null);
  const speakingNow = tiles.find((t) => t.isSpeaking && !t.isLocal);
  if (speakingNow) lastSpeaker.current = speakingNow.identity;

  // Um vídeo em evidência, de dois jeitos: maximizado (ocupa a área da chamada inteira, sem
  // painel) ou em tela cheia (ocupa o monitor, Fullscreen do navegador). As miniaturas embaixo
  // trocam o vídeo sem sair. Esc sai da tela cheia (volta ao maximizado) e depois do maximizado.
  const [maxKey, setMaxKey] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const maxRef = useRef<HTMLDivElement>(null);
  // Sair da tela cheia quando volta ao maximizado ou restaura (a entrada é pedida no clique:
  // o navegador só deixa durante o gesto da pessoa).
  useEffect(() => {
    if ((!maxKey || !full) && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, [maxKey, full]);
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    if (!maxKey || full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMaxKey(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maxKey, full]);
  const maximize = (key: string) => {
    setFull(false);
    setMaxKey(key);
  };
  const fullscreen = (key: string) => {
    setMaxKey(key);
    setFull(true);
    // A página inteira vai para a tela cheia e o vídeo cobre tudo (fixed). Recusou: fica maximizado.
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) {
      root.requestFullscreen().catch(() => setFull(false));
    }
  };
  const restore = () => {
    setFull(false);
    setMaxKey(null);
  };

  const visible = lectureMode
    ? tiles.filter((t) => t.canPublish)
    : tiles.length > CROWD
      ? tiles.filter(isActive)
      : tiles;
  const hidden = tiles.length - visible.length;
  const all = pieces(visible);
  const pinned = pinnedPieces(all, pinnedIds);

  const extras: StageExtras = {
    pinnedKeys: new Set(pinned.map((p) => p.key)),
    maxKey,
    onMaximize: maximize,
    onFullscreen: fullscreen,
    onPin: (value) => {
      // Clicar no que já está fixado solta; senão, entra junto com os outros fixados.
      const sharing = new Set(screenSharers(tiles).map((t) => t.identity));
      withPinTransition(() => setPinned(togglePin(pinnedIds, value, (id) => sharing.has(id))));
    },
    cameraQuality: cameraQualityFor(tiles.length),
    screenQuality: screenQualityFor(tiles.length),
  };

  const audience =
    hidden > 0 ? (
      <p className="stage-audience tabular" data-testid="audience-count">
        {/* O cartão mede a própria largura (container) e se arruma: rostos ao lado do texto,
            em cima dele ou some, conforme o espaço. */}
        <span className="stage-audience-body">
          <span className="stage-audience-faces" aria-hidden="true">
            {tiles
              .filter((t) => !visible.includes(t))
              .slice(0, 4)
              .map((t) => (
                <Avatar key={t.identity} name={t.name} url={t.avatarUrl} size="md" />
              ))}
          </span>
          <span className="stage-audience-text">
            <span className="stage-audience-label">
              {lectureMode ? 'Na plateia' : 'Só ouvindo'}
              <span className="sr-only">:</span>
            </span>{' '}
            <span className="stage-audience-count">
              {hidden} {hidden === 1 ? 'pessoa' : 'pessoas'}
            </span>
          </span>
        </span>
      </p>
    ) : null;

  if (lectureMode && visible.length === 0) {
    return (
      <div className="stage-empty" data-testid="empty-stage">
        <Icon name="stadium" size="2.5rem" />
        <p className="text-lg font-bold text-zinc-50">O palco está vazio.</p>
        <p className="max-w-md text-sm text-zinc-400">
          Ninguém transmite até um admin subir alguém ao palco, pela lista de pessoas.
        </p>
        {onStageSelf && (
          <button type="button" onClick={onStageSelf} className="btn btn-primary">
            <Icon name="person_add" size="1.1rem" />
            Subir ao palco
          </button>
        )}
        {audience}
      </div>
    );
  }

  const maxPiece = maxKey ? all.find((p) => p.key === maxKey) : undefined;
  if (maxPiece) {
    const others = all.filter((p) => p !== maxPiece);
    // Nem o vídeo principal nem as miniaturas têm botões próprios (a barra do canto cuida, e o
    // clique na miniatura troca o vídeo): assim nenhum botão fica por cima de outro.
    const bare: StageExtras = {
      ...extras,
      onPin: undefined,
      onMaximize: undefined,
      onFullscreen: undefined,
    };
    const what = maxPiece.kind === 'screen' ? screenName(maxPiece.tile) : maxPiece.tile.name;
    return (
      <div ref={maxRef} className="stage-max" data-layout="max" data-full={full || undefined}>
        <div className="stage-max-main">
          <PieceView piece={maxPiece} extras={bare} />
        </div>
        {others.length > 0 && (
          <div className="stage-max-strip" role="group" aria-label="Trocar o vídeo em destaque">
            {others.map((p) => (
              <div key={p.key} className="stage-max-thumb">
                <PieceView piece={p} small extras={bare} />
                <button
                  type="button"
                  className="stage-max-hit"
                  onClick={() => setMaxKey(p.key)}
                  aria-label={`Ver em destaque: ${p.kind === 'screen' ? screenName(p.tile) : p.tile.name}`}
                />
              </div>
            ))}
          </div>
        )}
        <div className="stage-max-bar" role="group" aria-label={`Vendo ${what} em destaque`}>
          {full ? (
            <button type="button" className="stage-max-exit" onClick={() => setFull(false)}>
              <Icon name="fullscreen_exit" size="1.05rem" />
              Sair da tela cheia
            </button>
          ) : (
            <button
              type="button"
              className="stage-max-exit"
              onClick={() => fullscreen(maxPiece.key)}
            >
              <Icon name="fullscreen" size="1.05rem" />
              Tela cheia
            </button>
          )}
          <button type="button" className="stage-max-exit" onClick={restore}>
            <Icon name="close_fullscreen" size="1rem" />
            Restaurar
          </button>
        </div>
      </div>
    );
  }
  const plan = planStage(all, { layout, pinned, lastSpeaker: lastSpeaker.current });
  // Com algum vídeo no palco, quem está só no áudio ganha um quadro compacto (não um 16:9
  // enorme só com o avatar no meio).
  const anyVideo = all.some(hasVideo);
  const isVoice = (p: Piece) => anyVideo && !hasVideo(p);

  if (plan.mode === 'focus') {
    // Em destaque: os fixados (todos do mesmo tamanho), ou a tela, ou quem está falando. Na
    // faixa, todo o resto (dá para fixar qualquer um dali, inclusive a tela).
    const { mains, rest } = plan;
    const cells = mains.map((p) => (
      <div key={p.key} className="stage-cell" style={{ viewTransitionName: transitionName(p.key) }}>
        <PieceView piece={p} extras={extras} />
      </div>
    ));
    return (
      <div
        className="stage-focus"
        data-layout="focus"
        data-strip={rest.length > 0 || audience ? true : undefined}
      >
        {mains.length > 1 ? (
          <div
            className="stage-pinned"
            data-testid="pinned-grid"
            data-slots=""
            style={
              {
                '--cols': columnsFor(mains.length),
                '--cols-sm': mains.length <= 2 ? 1 : 2,
                ...slotVars(mains.length),
              } as React.CSSProperties
            }
          >
            {cells}
          </div>
        ) : (
          cells
        )}
        {(rest.length > 0 || audience) && (
          <div className="stage-strip">
            {rest.map((p) => (
              <div
                key={p.key}
                className="stage-cell stage-thumb"
                data-audio-only={isVoice(p) || undefined}
                style={{ viewTransitionName: transitionName(p.key) }}
              >
                <PieceView piece={p} small extras={extras} />
              </div>
            ))}
            {/* Quem só assiste: um cartão na fileira, ao lado das miniaturas (nada por cima). */}
            {audience && (
              <div className="stage-cell stage-thumb stage-audience-cell">{audience}</div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (plan.mode === 'split') {
    // Mosaico com tela (ou câmeras e gente só no áudio): os vídeos com a área grande, as outras
    // pessoas numa coluna ao lado (no celular em pé, embaixo).
    const { mains, side } = plan;
    return (
      <div
        className="stage-split"
        data-layout="mosaic"
        data-split=""
        data-side-many={side.length > 5 || undefined}
      >
        <div
          className="stage-split-main"
          data-dense={mains.length >= 3 || undefined}
          data-slots={mains.length >= 3 ? '' : undefined}
          style={
            {
              '--cols': columnsFor(mains.length),
              '--cols-sm': mains.length <= 2 ? 1 : 2,
              ...(mains.length >= 3 ? slotVars(mains.length) : {}),
            } as React.CSSProperties
          }
        >
          {mains.map((p) => (
            <div
              key={p.key}
              className="stage-cell"
              style={{ viewTransitionName: transitionName(p.key) }}
            >
              <PieceView piece={p} extras={extras} />
            </div>
          ))}
        </div>
        <div className="stage-side" role="group" aria-label="Pessoas na chamada">
          {side.map((p) => (
            <div
              key={p.key}
              className="stage-cell stage-side-item"
              data-audio-only={isVoice(p) || undefined}
              style={{ viewTransitionName: transitionName(p.key) }}
            >
              <PieceView piece={p} small compact={isVoice(p)} extras={extras} />
            </div>
          ))}
          {audience && <div className="stage-side-item stage-audience-cell">{audience}</div>}
        </div>
      </div>
    );
  }

  const cols = columnsFor(all.length);
  // O cartão "Só ouvindo" ocupa um quadro da grade também.
  const cells = all.length + (audience ? 1 : 0);
  const dense = all.length >= 3;
  return (
    <div
      className="stage-mosaic"
      data-layout="mosaic"
      data-dense={dense || undefined}
      data-slots={dense ? '' : undefined}
      style={
        {
          '--cols': cols,
          '--cols-sm': all.length <= 2 ? 1 : 2,
          ...(dense ? slotVars(cells) : {}),
        } as React.CSSProperties
      }
    >
      {all.map((p) => (
        <div
          key={p.key}
          className="stage-cell"
          style={{ viewTransitionName: transitionName(p.key) }}
        >
          <PieceView piece={p} extras={extras} />
        </div>
      ))}
      {audience && <div className="stage-cell stage-audience-cell">{audience}</div>}
    </div>
  );
}

/** Identifica as faixas de áudio de cada pessoa: só muda quando alguém liga/desliga o som. */
function audioSignature(participants: RemoteParticipant[]): string {
  return participants
    .map((p) =>
      [Track.Source.Microphone, Track.Source.ScreenShareAudio]
        .map((source) => p.getTrackPublication(source)?.track?.sid ?? '')
        .join(','),
    )
    .join('|');
}

/**
 * Toca o áudio de quem está na sala (microfone e áudio de tela). Os elementos de áudio
 * ficam escondidos e só são recriados quando as faixas mudam (não a cada re-render, o que
 * cortaria o som).
 */
export function RemoteAudio({ participants }: { participants: RemoteParticipant[] }) {
  const container = useRef<HTMLDivElement>(null);
  const latest = useRef(participants);
  latest.current = participants;
  const signature = audioSignature(participants);
  const prefs = useAudioPrefs();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  /** Cada som tocando: de quem é, o elemento e (só acima de 100%) o amplificador. */
  const playing = useRef<
    {
      identity: string;
      source: AudioSource;
      track: MediaStreamTrack;
      el: HTMLMediaElement;
      boost?: Boost;
    }[]
  >([]);

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const cleanups: (() => void)[] = [];
    playing.current = [];
    for (const p of latest.current) {
      for (const source of [Track.Source.Microphone, Track.Source.ScreenShareAudio]) {
        const track = p.getTrackPublication(source)?.track;
        if (!track) continue;
        const el = track.attach();
        root.appendChild(el);
        const kind: AudioSource = source === Track.Source.Microphone ? 'voz' : 'tela';
        const entry = { identity: p.identity, source: kind, track: track.mediaStreamTrack, el };
        playing.current.push(entry);
        applyVolume(
          entry,
          effectiveVolume(prefsRef.current, p.identity, kind),
          prefsRef.current.outputId,
        );
        cleanups.push(() => {
          (entry as { boost?: Boost }).boost?.close();
          track.detach(el);
          el.remove();
        });
      }
    }
    return () => cleanups.forEach((fn) => fn());
  }, [signature]);

  // Mudou o volume de alguém, silenciou ou desligou o som da sala: aplica sem recriar nada.
  useEffect(() => {
    for (const entry of playing.current) {
      applyVolume(entry, effectiveVolume(prefs, entry.identity, entry.source), prefs.outputId);
    }
  }, [prefs]);

  return <div ref={container} hidden aria-hidden="true" data-testid="remote-audio" />;
}

/** Amplificador do navegador para tocar acima de 100% (só para quem foi aumentado). */
interface Boost {
  gain: GainNode;
  ctx: AudioContext & { setSinkId?: (id: string) => Promise<void> };
  sinkId: string;
  close: () => void;
}

function applyVolume(
  entry: { track: MediaStreamTrack; el: HTMLMediaElement; boost?: Boost },
  volume: number,
  outputId = '',
) {
  if (volume <= 1) {
    entry.boost?.close();
    entry.boost = undefined;
    entry.el.muted = volume === 0;
    entry.el.volume = volume;
    return;
  }
  // Acima de 100%: o elemento fica mudo e o som passa por um ganho do Web Audio.
  if (!entry.boost) {
    try {
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(new MediaStream([entry.track]));
      const gain = ctx.createGain();
      src.connect(gain).connect(ctx.destination);
      void ctx.resume().catch(() => undefined);
      entry.boost = {
        gain,
        ctx,
        sinkId: '',
        close: () => {
          src.disconnect();
          gain.disconnect();
          void ctx.close().catch(() => undefined);
        },
      };
    } catch {
      // Sem Web Audio: fica no máximo do elemento (100%).
      entry.el.muted = false;
      entry.el.volume = 1;
      return;
    }
  }
  entry.el.muted = true;
  entry.boost.gain.gain.value = volume;
  // O amplificador sai pela mesma saída de som escolhida (Chrome/Edge).
  if (entry.boost.sinkId !== outputId && entry.boost.ctx.setSinkId) {
    entry.boost.sinkId = outputId;
    void entry.boost.ctx.setSinkId(outputId).catch(() => undefined);
  }
}
