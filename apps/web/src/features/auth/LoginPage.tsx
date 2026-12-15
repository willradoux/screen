import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { Icon } from '../../shared/ui/Icon';
import { Alert } from '../../shared/ui/ui';
import { LogoMark } from '../../shared/ui/Wordmark';
import { api } from '../../shared/lib/api';
import { messageFor } from '../../shared/lib/errors';
import { safeRedirect } from '../../shared/lib/format';
import { isRoomPath } from '../../shared/lib/paths';
import { useAsync } from '../../shared/lib/useAsync';

/**
 * Login (design premium, tela 04): à esquerda os números de agora da comunidade (quantas pessoas
 * estão na voz e quantas lives estão abertas, de `GET /public/now`: só números, ninguém
 * identificado); à direita o logo, a frase e o único botão. A API termina
 * o fluxo do Discord redirecionando para cá com `?error=<CODE>` quando algo dá errado
 * (docs/backend/autenticacao.md). Quem veio de um link de sala volta direto para ela.
 */
export function LoginPage() {
  const [params] = useSearchParams();
  const { state } = useAuth();
  const redirect = safeRedirect(params.get('redirect'));
  const errorCode = params.get('error');

  // Já logado: segue para onde queria ir.
  if (state.status === 'authenticated') return <Navigate to={redirect} replace />;

  const denied = state.status === 'denied' ? state.code : null;
  const code = errorCode ?? denied;
  const toRoom = isRoomPath(redirect);

  return (
    <div className="login2">
      <div className="login2-art">
        <NowPanel />
      </div>

      <main className="login2-side">
        <div className="login2-body rise">
          <LogoMark className="login2-logo" />
          <h1 className="login2-title">
            {toRoom ? 'Falta só entrar.' : 'As calls do Acelera DEV, no navegador.'}
          </h1>
          <p className="login2-sub">
            {toRoom
              ? 'Entre com o Discord e você volta direto para a sala.'
              : 'Tela, câmera e voz junto com o Discord, sem instalar nada. Funciona no PC e no celular.'}
          </p>
          {code && (
            <Alert tone="error" title="Não foi possível entrar">
              {messageFor(code)}
            </Alert>
          )}
          <a href={api.loginUrl(redirect)} className="login2-cta">
            Entrar com Discord
            <Icon name="arrow_forward" size="1.2rem" />
          </a>
          <p className="login2-note">
            Sem senha nova: você entra com a sua conta do Discord. Nas lives, também precisa estar
            na call de voz.
          </p>
        </div>
        <footer className="login2-foot">
          <span>Acelera DEV</span>
          <span className="flex gap-5">
            <Link to="/features">Como funciona</Link>
            <Link to="/sobre">Conhecer o screen</Link>
          </span>
        </footer>
      </main>
    </div>
  );
}

/** "N pessoas na voz agora" (zero: "Ninguém na voz agora"). */
function inVoiceText(n: number): string {
  if (n === 0) return 'Ninguém na voz agora';
  return `${n} ${n === 1 ? 'pessoa' : 'pessoas'} na voz agora`;
}

/** "N salas ao vivo" (zero: "Nenhuma sala ao vivo"). */
function liveRoomsText(n: number): string {
  if (n === 0) return 'Nenhuma sala ao vivo';
  return `${n} ${n === 1 ? 'sala' : 'salas'} ao vivo`;
}

/**
 * O que está rolando agora no Discord, em números. Carregando: o painel aparece vazio e discreto.
 * Se a consulta falhar (ou o bot ainda estiver iniciando), o painel some sem atrapalhar o login.
 */
function NowPanel() {
  const { state } = useAsync(() => api.public.now());
  if (state.status === 'error') return null;
  if (state.status === 'ready' && !state.data.ready) return null;
  const now = state.status === 'ready' ? state.data : null;
  return (
    <section
      className="login2-now"
      aria-label="Agora no Acelera DEV"
      aria-busy={!now || undefined}
      data-loading={!now || undefined}
    >
      <p className="login2-now-kicker">
        <i className="login2-dot" />
        Agora no Discord
      </p>
      <p className="login2-now-line">{now ? inVoiceText(now.inVoice) : '\u00a0'}</p>
      <p className="login2-now-line login2-now-sub">
        {now ? liveRoomsText(now.liveRooms) : '\u00a0'}
      </p>
    </section>
  );
}
