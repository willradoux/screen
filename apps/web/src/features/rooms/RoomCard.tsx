import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOptionalAuth } from '../auth/AuthProvider';
import { api } from '../../shared/lib/api';
import { describeError } from '../../shared/lib/errors';
import { isAdmin } from '../../shared/lib/moderation-rules';
import { formatDateTime, formatWatching } from '../../shared/lib/format';
import type { Room } from '../../shared/lib/types';
import { Avatar, Badge } from '../../shared/ui/ui';
import { usePersonTint } from '../../shared/lib/personColor';
import { Icon } from '../../shared/ui/Icon';
import type { Person } from '../../shared/ui/Widget';
import { roomPath } from '../../shared/lib/paths';

export function StatusBadge({ room }: { room: Pick<Room, 'type' | 'status'> }) {
  if (room.status === 'OPEN') {
    return room.type === 'LIVE' ? (
      <Badge tone="live">Ao vivo</Badge>
    ) : (
      <Badge tone="open">Aberta</Badge>
    );
  }
  if (room.status === 'SCHEDULED') return <Badge tone="scheduled">Agendada</Badge>;
  if (room.status === 'CANCELED') return <Badge tone="warn">Cancelada</Badge>;
  return <Badge>Encerrada</Badge>;
}

/**
 * Uma sala (live ou reunião) como card: capa com o degradê do tema, o estado e quem está na
 * call; embaixo, o nome em negrito e as informações em cinza. O botão redondo de entrar aparece
 * na capa ao passar o mouse (sempre visível no toque e no foco); clicar no card também entra.
 */
export function RoomCard({
  room,
  onChanged,
  members,
  memberCount,
}: {
  room: Room;
  onChanged?: () => void;
  /** Quem está na call agora (lives), para mostrar na capa. */
  members?: Person[];
  /** Total real de pessoas na voz (a lista `members` pode vir cortada). */
  memberCount?: number;
}) {
  const auth = useOptionalAuth();
  const canCancel = room.status === 'SCHEDULED' && !!auth?.user && isAdmin(auth.user.role);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const titleId = useId();
  const navigate = useNavigate();

  async function cancel() {
    setBusy(true);
    setFailure(null);
    try {
      await api.meetings.cancel(room.id);
      onChanged?.();
    } catch (err) {
      setFailure(describeError(err));
      setBusy(false);
    }
  }

  // Só o essencial embaixo do nome; o estado (ao vivo, em espera) já está na capa.
  const when = room.status === 'SCHEDULED' ? `Começa em ${formatDateTime(room.startsAt)}` : '';
  const session =
    room.type === 'LIVE' && room.status === 'OPEN' && room.mediaState !== 'ACTIVE'
      ? 'Ao entrar, você ativa a sessão.'
      : null;

  const tone =
    room.status === 'OPEN'
      ? room.type === 'LIVE' && room.mediaState !== 'ACTIVE'
        ? 'idle'
        : 'live'
      : room.status === 'SCHEDULED'
        ? 'live'
        : 'off';

  const open = room.status === 'OPEN';
  // Duas contagens diferentes: quem está assistindo no Screen (contra o limite da sala) e quem
  // está no canal de voz do Discord (os `members`, na capa). Agendada e vazia: nem fala.
  const watching =
    open || room.participantCount > 0
      ? formatWatching(room.participantCount, room.maxParticipants)
      : null;
  // Capa tingida com a cor da foto de quem está na call (ou uma cor fixa da sala).
  const host = members?.[0];
  const tint = usePersonTint(host ? (host.displayName ?? host.userId) : room.id, host?.avatarUrl);
  const names = (members ?? []).map((m) => m.displayName ?? 'alguém');
  const inCall = Math.max(memberCount ?? 0, names.length);
  const shown = names.slice(0, 2);
  const rest = inCall - shown.length;
  const withWho =
    shown.length === 0
      ? null
      : rest > 0
        ? `Na voz: ${shown.join(', ')} e mais ${rest}`
        : `Na voz: ${shown.join(' e ')}`;

  return (
    <article
      className="sp-card"
      data-testid="room-row"
      aria-labelledby={titleId}
      onClick={(e) => {
        // O card inteiro leva para a sala (o botão redondo é o caminho do teclado).
        if ((e.target as HTMLElement).closest('a, button')) return;
        navigate(roomPath(room.id));
      }}
    >
      <div className="sp-cover" data-tone={tone} style={tint}>
        <span className="sp-cover-badge">
          {tone === 'idle' ? <Badge>Em espera</Badge> : <StatusBadge room={room} />}
        </span>
        {host ? (
          <span aria-hidden="true" className="sp-cover-host">
            <Avatar name={host.displayName ?? '?'} url={host.avatarUrl} size="lg" />
          </span>
        ) : (
          <span aria-hidden="true" className="sp-cover-icon">
            <Icon name={room.type === 'LIVE' ? 'videocam' : 'calendar_month'} size="2rem" />
          </span>
        )}
        {inCall > 0 && (
          <span className="sp-cover-chip" title="No canal de voz do Discord">
            {inCall} na voz
          </span>
        )}

        <Link
          to={roomPath(room.id)}
          aria-label={open ? 'Entrar' : 'Ver sala'}
          aria-describedby={titleId}
          title={open ? 'Entrar' : 'Ver sala'}
          className="sp-play"
          data-open={open || undefined}
        >
          <Icon name={open ? 'play_arrow' : 'arrow_forward'} size="1.5rem" />
        </Link>
      </div>

      <h3 id={titleId} className="sp-card-title">
        {room.title}
      </h3>
      <p className="sp-card-sub">
        {room.type === 'LIVE' ? 'Live' : 'Reunião'}
        {watching && ` · ${watching}`}
      </p>
      {withWho && <p className="sp-card-sub">{withWho}</p>}
      {when && <p className="sp-card-sub">{when}</p>}
      {room.description && <p className="sp-card-desc">{room.description}</p>}
      {session && <p className="sp-card-note">{session}</p>}
      {failure && <p className="sp-card-note text-red-400">{failure}</p>}

      {canCancel && (
        <div className="sp-card-actions">
          {confirming ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void cancel()}
                className="btn btn-danger btn-sm"
              >
                Cancelar mesmo
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="btn btn-ghost btn-sm"
              >
                Voltar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="btn btn-ghost btn-sm text-red-300!"
            >
              Cancelar
            </button>
          )}
        </div>
      )}
    </article>
  );
}
