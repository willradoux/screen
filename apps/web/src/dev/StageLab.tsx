import type { TrackPublication } from 'livekit-client';
import { useEffect, useMemo, useState } from 'react';
import { Creature } from '../shared/ui/Creature';
import { Stage, STAGE_LAYOUTS, type StageLayout } from '../features/call/Stage';
import type { Tile } from '../features/call/useParticipants';

/*
 * Laboratório do palco (SÓ em desenvolvimento, rota /__lab): pessoas falsas com vídeo gerado
 * num canvas (câmera em pé, deitada, sem câmera, tela compartilhada), para testar layouts e
 * responsividade sem precisar de várias pessoas numa chamada. Não entra no build de produção.
 */

function fakeStream(w: number, h: number, hue: number, label: string): MediaStream {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  let t = 0;
  const draw = () => {
    t += 1;
    ctx.fillStyle = `hsl(${hue} 45% 30%)`;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `hsl(${hue} 60% 60%)`;
    ctx.beginPath();
    ctx.arc(w / 2 + Math.sin(t / 20) * w * 0.1, h * 0.45, Math.min(w, h) * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `${Math.round(Math.min(w, h) / 12)}px sans-serif`;
    ctx.fillText(`${label} ${w}×${h}`, 16, h - 20);
  };
  draw();
  window.setInterval(draw, 100);
  return canvas.captureStream(10);
}

function fakePub(w: number, h: number, hue: number, label: string): TrackPublication {
  const stream = fakeStream(w, h, hue, label);
  return {
    trackSid: `${label}-${w}x${h}`,
    track: {
      sid: `${label}-${w}x${h}`,
      attach: (el: HTMLVideoElement) => {
        el.srcObject = stream;
        void el.play().catch(() => undefined);
        return el;
      },
      detach: (el: HTMLVideoElement) => {
        el.srcObject = null;
        return el;
      },
    },
  } as unknown as TrackPublication;
}

function person(identity: string, name: string, extra: Partial<Tile> = {}): Tile {
  return {
    identity,
    name,
    avatarUrl: null,
    role: 'MEMBER',
    isLocal: false,
    isSpeaking: false,
    micOn: true,
    canPublish: true,
    cameraPub: undefined,
    screenPub: undefined,
    screenPublished: Boolean(extra.screenPub),
    ...extra,
  } as Tile;
}

const NAMES = [
  'Ana',
  'Beto',
  'Caio',
  'Duda',
  'Edu',
  'Fabi',
  'Gui',
  'Hana',
  'Ivo',
  'Juca',
  'Kika',
  'Lia',
];

/** N câmeras deitadas (webcam comum), para ver o mosaico crescer. */
const cameras = (n: number): Tile[] =>
  Array.from({ length: n }, (_, i) =>
    person(`c${i}`, NAMES[i % NAMES.length]!, {
      cameraPub: fakePub(1280, 720, (i * 47) % 360, 'Cam'),
    }),
  );

/** Live com a tela de alguém (que não liga a câmera) e mais `voices` pessoas só no áudio. */
const screenAndVoices = (voices: number, cams = 0): Tile[] => [
  person('s', 'Gabi', { screenPub: fakePub(1920, 1080, 330, 'Tela') }),
  ...cameras(cams),
  ...Array.from({ length: voices - 1 }, (_, i) =>
    person(`v${i}`, NAMES[(i + cams) % NAMES.length]!, {
      isSpeaking: i === 1,
      micOn: i % 3 !== 2,
    }),
  ),
];

const SCENES: { id: string; label: string; make: () => Tile[] }[] = [
  ...[1, 2, 3, 4, 6, 9, 12, 16, 25].map((n) => ({
    id: `cams${n}`,
    label: `${n} ${n === 1 ? 'câmera' : 'câmeras'}`,
    make: () => cameras(n),
  })),
  {
    id: 'screen',
    label: 'Tela + câmera em pé + sem câmera',
    make: () => [
      person('v', 'Hugo', { screenPub: fakePub(1920, 1080, 330, 'Tela') }),
      person('b', 'Iris', { cameraPub: fakePub(720, 1280, 200, 'Cam') }),
      person('me', 'Você', { isLocal: true }),
    ],
  },
  {
    // 1 tela + 3 câmeras: com ?pin=all vira a grade 2x2 dos fixados (a do bug das câmeras
    // achatadas num monitor largo).
    id: 'screen-cams3',
    label: 'Tela + 3 câmeras',
    make: () => [
      person('s', 'Gabi', { screenPub: fakePub(1920, 1080, 330, 'Tela') }),
      ...cameras(3),
    ],
  },
  {
    id: 'cams-portrait',
    label: '4 câmeras (uma em pé)',
    make: () => [...cameras(3), person('p', 'Lia', { cameraPub: fakePub(720, 1280, 200, 'Cam') })],
  },
  {
    id: 'two',
    label: '2 câmeras (deitada e em pé)',
    make: () => [
      person('a', 'Ana', { cameraPub: fakePub(1280, 720, 20, 'Cam') }),
      person('b', 'Beto', { cameraPub: fakePub(720, 1280, 140, 'Cam') }),
    ],
  },
  {
    id: 'six',
    label: '6 pessoas variadas',
    make: () => [
      person('a', 'Ana', { cameraPub: fakePub(1280, 720, 20, 'Cam'), isSpeaking: true }),
      person('b', 'Beto', { cameraPub: fakePub(720, 1280, 140, 'Cam') }),
      person('c', 'Caio', { isSpeaking: true }),
      person('d', 'Duda', { cameraPub: fakePub(1280, 720, 260, 'Cam') }),
      person('e', 'Edu', { micOn: false }),
      person('me', 'Você', { isLocal: true, cameraPub: fakePub(1280, 720, 90, 'Cam') }),
    ],
  },
  {
    id: 'screen5',
    label: 'Tela + 5 sem câmera (live)',
    make: () => screenAndVoices(5),
  },
  {
    id: 'screen8',
    label: 'Tela + 8 sem câmera',
    make: () => screenAndVoices(8),
  },
  {
    id: 'screen-mixed',
    label: '2 câmeras + tela + 4 sem câmera',
    make: () => screenAndVoices(5, 2),
  },
  {
    id: 'voices6',
    label: '6 sem câmera (só áudio)',
    make: () => screenAndVoices(7).slice(1),
  },
  {
    id: 'churn',
    label: 'Tela + gente entrando e saindo (a cada 2 s)',
    make: () => screenAndVoices(9),
  },
  {
    id: 'churn-cams',
    label: 'Câmeras entrando e saindo (a cada 2 s)',
    make: () => cameras(9),
  },
  {
    id: 'crowd',
    label: 'Sala grande (40 ouvindo)',
    make: () => [
      person('a', 'Ana', { cameraPub: fakePub(1280, 720, 20, 'Cam') }),
      person('me', 'Você', { isLocal: true }),
      ...Array.from({ length: 40 }, (_, i) =>
        person(`q${i}`, `P${i}`, { micOn: false, canPublish: false }),
      ),
    ],
  },
  {
    id: 'crowd-cams',
    label: 'Sala grande com 3 câmeras (25 ouvindo)',
    make: () => [
      ...cameras(3),
      ...Array.from({ length: 25 }, (_, i) =>
        person(`q${i}`, NAMES[i % NAMES.length]!, { micOn: false, canPublish: false }),
      ),
    ],
  },
];

const SIZES = [
  { id: 'desk', label: 'Computador', w: 0, h: 0 },
  { id: 'phone', label: 'Celular em pé (360×640)', w: 360, h: 640 },
  { id: 'phone-land', label: 'Celular deitado (720×340)', w: 720, h: 340 },
  { id: 'tablet', label: 'Tablet (768×900)', w: 768, h: 900 },
];

/** /__lab?pet mostra só o bichinho, grande, para ver a animação. */
export default function Lab() {
  return new URLSearchParams(window.location.search).has('pet') ? (
    <div className="grid h-dvh place-items-center bg-[#121212] text-white">
      <Creature className="h-40" />
    </div>
  ) : (
    <StageLab />
  );
}

function StageLab() {
  // ?scene=cams4&layout=mosaic&size=phone abre direto numa combinação (bom para prints).
  const query = new URLSearchParams(window.location.search);
  const [scene, setScene] = useState(query.get('scene') ?? 'screen');
  const [layout, setLayout] = useState<StageLayout>(
    (query.get('layout') as StageLayout | null) ?? 'auto',
  );
  const [lecture, setLecture] = useState(query.has('lecture'));
  const [size, setSize] = useState(query.get('size') ?? SIZES[0]!.id);
  const frame = SIZES.find((x) => x.id === size)!;
  const all = useMemo(() => SCENES.find((s) => s.id === scene)!.make(), [scene]);
  // Cenas "churn": entra e sai gente a cada 2 s (de 5 a 9 pessoas), para ver se a grade pula.
  const [count, setCount] = useState(5);
  useEffect(() => {
    if (!scene.startsWith('churn')) return;
    let up = true;
    const id = window.setInterval(() => {
      setCount((n) => {
        if (n >= 9) up = false;
        if (n <= 5) up = true;
        return up ? n + 1 : n - 1;
      });
    }, 2000);
    return () => window.clearInterval(id);
  }, [scene]);
  const tiles = scene.startsWith('churn') ? all.slice(0, count) : all;
  // ?pin=all fixa todas as telas e câmeras (a grade dos fixados).
  const pins =
    query.get('pin') === 'all'
      ? tiles.flatMap((t) => [
          ...(t.screenPub ? [t.identity] : []),
          ...(t.cameraPub ? [`cam:${t.identity}`] : []),
        ])
      : undefined;
  const pinProps = pins ? { pinnedIds: pins, onPinnedChange: () => undefined } : {};
  const room = query.has('room');
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!room) return;
    const id = window.setInterval(() => setIdle((v) => !v), 2500);
    return () => window.clearInterval(id);
  }, [room]);

  return (
    <div className="flex h-dvh flex-col gap-2 bg-zinc-950 p-2 text-sm text-zinc-200">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Cena"
          value={scene}
          onChange={(e) => setScene(e.target.value)}
          className="rounded bg-zinc-900 px-2 py-1"
        >
          {SCENES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Layout"
          value={layout}
          onChange={(e) => setLayout(e.target.value as StageLayout)}
          className="rounded bg-zinc-900 px-2 py-1"
        >
          {STAGE_LAYOUTS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Tamanho"
          value={size}
          onChange={(e) => setSize(e.target.value)}
          className="rounded bg-zinc-900 px-2 py-1"
        >
          {SIZES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={lecture} onChange={(e) => setLecture(e.target.checked)} />
          Palco ligado
        </label>
      </div>
      {room ? (
        // ?room: o palco dentro da mesma moldura da chamada (.call-frame), com a barra de
        // controles sumindo e voltando a cada 2,5 s (o palco cresce e encolhe, como na call).
        <div className="call-frame min-h-0 flex-1" data-idle={idle || undefined}>
          <div className="call-main h-full">
            <section aria-label="Chamada" className="call-screen" data-testid="lab-screen">
              <div className="min-w-0 space-y-3 pt-1">
                <Stage tiles={tiles} layout={layout} lectureMode={lecture} {...pinProps} />
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div
          className="call-screen mx-auto min-h-0 flex-1"
          data-testid="lab-screen"
          style={frame.w ? { width: frame.w, height: frame.h, flex: 'none' } : { width: '100%' }}
        >
          <Stage tiles={tiles} layout={layout} lectureMode={lecture} {...pinProps} />
        </div>
      )}
    </div>
  );
}
