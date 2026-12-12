/**
 * Endereços do backend. Em produção vêm do ambiente de build da Vercel
 * (VITE_API_URL e VITE_SOCKET_URL); em desenvolvimento apontam para localhost.
 */
const trim = (url: string) => url.replace(/\/+$/, '');

export const API_URL = trim(import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1');
export const SOCKET_URL = trim(import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:3000');

/**
 * LP separada (outro subdomínio, outro container). No app: para onde vai quem chega deslogado no
 * endereço principal; vazio (dev) = a LP fica dentro do app, em /sobre.
 */
export const LANDING_URL = resolveLandingUrl(
  import.meta.env.VITE_LANDING_URL,
  typeof window === 'undefined' ? undefined : window.location.origin,
);

/**
 * Normaliza a LP separada. Se ela apontar para a mesma origem do app, a "LP" é o próprio app:
 * redirecionar para lá recarregaria o "/" do web em loop (deslogado) ou cairia no /dashboard
 * (logado). Nesse caso vale como vazio, e a LP fica em /sobre.
 */
export function resolveLandingUrl(raw: string | undefined, origin: string | undefined): string {
  const url = trim(raw?.trim() ?? '');
  if (!url || !origin) return url;
  try {
    return new URL(url, origin).origin === origin ? '' : url;
  } catch {
    return url;
  }
}
/** Na LP separada: o endereço do app (os botões "Salas", "Recursos"... levam para lá). */
export const APP_URL = trim(import.meta.env.VITE_APP_URL ?? '');
/** Este build é a LP separada (sem o roteador nem o login do app). */
export const LP_STANDALONE = import.meta.env.VITE_LP_STANDALONE === 'true';
