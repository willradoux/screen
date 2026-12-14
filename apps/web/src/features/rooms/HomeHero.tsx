import { Link } from 'react-router-dom';
import { HeroArtwork } from './HeroArtwork';
import { useOptionalAuth } from '../auth/AuthProvider';
import { callSize } from '../../shared/lib/calls';
import { timeUntil } from '../../shared/lib/format';
import { roomPath } from '../../shared/lib/paths';
import type { CallInfo, Room } from '../../shared/lib/types';
import { Icon, type IconName } from '../../shared/ui/Icon';
import { Wave } from '../../shared/ui/Wave';

/** "Bom dia", "Boa tarde" ou "Boa noite", pela hora de quem abre. */
function greeting(now = new Date()) {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** "em 3 h", "em 25 min", "em 2 dias". */
function inTime(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `em ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `em ${h} h`;
  return `em ${Math.round(h / 24)} dias`;
}

function Stat({ icon, value, label }: { icon: IconName; value?: string; label: string }) {
  return (
    <li className="hero-stat">
      <Icon name={icon} size="1.05rem" />
      <span>
        {value !== undefined && <strong className="tabular">{value}</strong>} {label}
      </span>
    </li>
  );
}

/**
 * Cabeçalho do início: a saudação, o que está acontecendo no Acelera agora (gente em call,
 * salas ao vivo, a próxima reunião) e atalhos, sobre as artes do tema selecionado.
 *
 * `calls === null`: a busca ainda não trouxe nada. Aí não afirma "0 pessoas": diz que está
 * carregando ou, com `failed`, o mesmo aviso da coluna do servidor.
 */
export function HomeHero({
  rooms,
  calls,
  failed = false,
}: {
  rooms: Room[];
  calls: CallInfo[] | null;
  failed?: boolean;
}) {
  const user = useOptionalAuth()?.user;
  const first = user?.displayName.split(/\s+/)[0];
  const inCall = calls?.reduce((n, c) => n + callSize(c), 0) ?? 0;
  const live = rooms.filter((r) => r.status === 'OPEN');
  const next = rooms
    .filter((r) => r.status === 'SCHEDULED' && r.startsAt)
    .sort((a, b) => (a.startsAt! < b.startsAt! ? -1 : 1))[0];
  const nextIn = next ? timeUntil(next.startsAt) : null;
  const liveFirst = live[0];

  return (
    <section className="home-hero" aria-label="Agora no Acelera">
      <HeroArtwork />
      <div className="hero-body">
        <p className="hero-kicker">
          <Wave active={inCall > 0} /> Acelera DEV agora
        </p>
        <h2 className="hero-title">
          {greeting()}
          {first ? `, ${first}` : ''}.
        </h2>
        <ul className="hero-stats">
          {calls === null ? (
            <Stat
              icon="group"
              label={
                failed ? 'Não deu pra carregar as calls. Tentando de novo…' : 'Carregando calls…'
              }
            />
          ) : (
            <Stat
              icon="group"
              value={String(inCall)}
              label={inCall === 1 ? 'pessoa em call' : 'pessoas em call'}
            />
          )}
          <Stat
            icon="smart_display"
            value={String(live.length)}
            label={live.length === 1 ? 'sala ao vivo' : 'salas ao vivo'}
          />
          {next && nextIn !== null && nextIn > 0 && (
            <Stat icon="calendar_month" value={inTime(nextIn)} label={`· ${next.title}`} />
          )}
        </ul>
        <div className="hero-actions">
          {liveFirst ? (
            <Link to={roomPath(liveFirst.id)} className="btn btn-primary">
              Entrar em {liveFirst.title.replace(/^Live - /, '')}
              <Icon name="arrow_forward" size="1rem" />
            </Link>
          ) : (
            <Link to="/reunioes" className="btn btn-primary">
              Ver reuniões
              <Icon name="arrow_forward" size="1rem" />
            </Link>
          )}
          <Link to="/guia" className="btn btn-ghost">
            Como usar
          </Link>
        </div>
      </div>
    </section>
  );
}

const TIPS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'keep',
    title: 'Fixe quem importa',
    text: 'Clique na pessoa no palco: volume só pra você, fixar em destaque, maximizar.',
  },
  {
    icon: 'screen_share',
    title: 'Tela com som',
    text: 'Ao compartilhar, a janela já abre em "Tela inteira", com o som do computador.',
  },
  {
    icon: 'wand_stars',
    title: 'Efeitos',
    text: 'Desfoque o fundo, troque a imagem atrás de você ou mude a voz, na varinha.',
  },
];

/** Dicas rápidas do que dá para fazer na chamada (com link para o Guia). */
export function HomeTips() {
  return (
    <section className="home-tips" aria-label="Dicas rápidas">
      {TIPS.map((t, i) => (
        <Link
          key={t.title}
          to="/guia"
          className="tip-card"
          style={{ animationDelay: `${i * 70}ms` }}
        >
          <span className="tip-icon">
            <Icon name={t.icon} size="1.15rem" />
          </span>
          <span className="tip-title">{t.title}</span>
          <span className="tip-text">{t.text}</span>
        </Link>
      ))}
    </section>
  );
}
