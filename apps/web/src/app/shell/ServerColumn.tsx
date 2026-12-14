import { Link } from 'react-router-dom';
import { callSize } from '../../shared/lib/calls';
import { formatDateTime } from '../../shared/lib/format';
import { roomPath } from '../../shared/lib/paths';
import type { CallInfo, Meeting } from '../../shared/lib/types';
import { AceleraMark } from '../../shared/ui/AceleraMark';
import { Icon } from '../../shared/ui/Icon';
import { Avatar } from '../../shared/ui/ui';
import { Wave } from '../../shared/ui/Wave';

/** Quantos avatares aparecem embaixo de cada call antes do "+N". */
const SHOWN = 5;

/** Uma call do servidor: o nome com a onda, e quem está nela embaixo (como no Discord). */
function Channel({ call }: { call: CallInfo }) {
  const people = callSize(call);
  const listed = call.members.slice(0, SHOWN);
  const live = Boolean(call.roomId);
  const row = (
    <>
      <Wave active={people > 0} />
      <span className="ch-name">{call.name}</span>
      {live && <span className="ch-live">ao vivo</span>}
      {people > 0 && <span className="ch-count tabular">{people}</span>}
    </>
  );
  return (
    <li className="ch" data-people={people > 0 || undefined}>
      {live && call.roomId ? (
        <Link
          to={roomPath(call.roomId)}
          className="ch-row"
          aria-label={`${call.name}: ao vivo, ${people} ${people === 1 ? 'pessoa' : 'pessoas'}. Entrar`}
        >
          {row}
        </Link>
      ) : (
        <span
          className="ch-row"
          title={
            people > 0
              ? 'Gente na call do Discord'
              : 'Entre nesta call no Discord para abrir a sala'
          }
        >
          {row}
        </span>
      )}
      {people > 0 && (
        <ul className="ch-members" aria-label={`Na ${call.name}`}>
          {listed.map((m) => (
            <li key={m.userId}>
              <Avatar name={m.displayName ?? 'Alguém'} url={m.avatarUrl} size="sm" />
              <span className="truncate">{m.displayName ?? 'Alguém'}</span>
            </li>
          ))}
          {people > listed.length && <li className="ch-more">+{people - listed.length}</li>}
        </ul>
      )}
    </li>
  );
}

/** Uma sala do Screen aberta numa call: a onda, o nome e quantas pessoas estão dentro da sala. */
function ActiveRoom({ call, roomId }: { call: CallInfo; roomId: string }) {
  const inRoom = call.roomParticipants ?? 0;
  return (
    <li className="ch">
      <Link
        to={roomPath(roomId)}
        className="ch-row"
        aria-label={`${call.name}: ${inRoom} ${inRoom === 1 ? 'pessoa' : 'pessoas'} na sala. Entrar`}
      >
        <Wave active={inRoom > 0} />
        <span className="ch-name">{call.name}</span>
        <span className="ch-room tabular">
          <span className="ch-room-dot" aria-hidden="true" />
          {inRoom} na sala
        </span>
      </Link>
    </li>
  );
}

/**
 * A coluna do servidor (como a lista de canais do Discord), sempre ligada ao Acelera DEV: as
 * calls de voz com quem está em cada uma (a onda mexe quando tem gente) e as próximas reuniões.
 */
export function ServerColumn({
  calls,
  meetings,
  failed = false,
}: {
  calls: CallInfo[] | null;
  meetings: Meeting[];
  /** A busca das calls falhou e ainda não tem nada pra mostrar: avisa em vez de "Carregando…". */
  failed?: boolean;
}) {
  const inCall = calls?.reduce((n, c) => n + callSize(c), 0) ?? 0;
  // As calls já chegam da API na ordem do Discord; aqui só se separam as que têm sala aberta.
  const active = calls?.filter((c) => c.roomId) ?? [];
  return (
    <section className="srv" aria-label="Acelera DEV">
      <header className="srv-head">
        <AceleraMark className="srv-mark" />
        <p className="srv-status">
          <span className="srv-dot" data-on={inCall > 0 || undefined} aria-hidden="true" />
          {calls === null
            ? failed
              ? 'Não deu pra carregar as calls. Tentando de novo…'
              : 'Carregando…'
            : inCall > 0
              ? `${inCall} ${inCall === 1 ? 'pessoa' : 'pessoas'} em call agora`
              : 'Ninguém em call agora'}
        </p>
      </header>

      {/* Primeira carga: o esqueleto das calls segura o lugar (senão a coluna pisca só com o
          "Carregando…" e a Administração, e tudo pula quando as calls chegam). */}
      {calls === null && !failed && (
        <div className="srv-group" aria-hidden="true" data-testid="srv-skeleton">
          <p className="hub-group">Calls de voz</p>
          <ul className="srv-list">
            {[64, 48, 72, 56, 40].map((w) => (
              <li key={w} className="ch-row">
                <span className="srv-skel" style={{ width: `${w}%` }} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {active.length > 0 && (
        <div className="srv-group">
          <p className="hub-group">Salas ativas · {active.length}</p>
          <ul className="srv-list" aria-label="Salas ativas">
            {active.map((c) => (
              <ActiveRoom key={c.id} call={c} roomId={c.roomId as string} />
            ))}
          </ul>
        </div>
      )}

      {calls && calls.length > 0 && (
        <div className="srv-group">
          <p className="hub-group">Calls de voz</p>
          <ul className="srv-list">
            {calls.map((c) => (
              <Channel key={c.id} call={c} />
            ))}
          </ul>
        </div>
      )}

      {meetings.length > 0 && (
        <div className="srv-group">
          <p className="hub-group">Próximas reuniões</p>
          <ul className="srv-list">
            {meetings.map((m) => (
              <li key={m.id}>
                <Link to="/reunioes" className="ch-row ch-meeting">
                  <Icon name="calendar_month" size="1rem" />
                  <span className="min-w-0 flex-1">
                    <span className="ch-name block">{m.title}</span>
                    <span className="ch-when block">{formatDateTime(m.startsAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
