import { supabase } from './supabase';

const SESSION_KEY = 'sessao_operador';
const DEFAULT_TTL_MINUTES = 480; // 8 horas

let monitorIniciado = false;
let encerrando = false;
let checando = false;
let supabaseValidado = false;

function getSessionTtlMs() {
  const minutos = Number(import.meta.env.VITE_SESSION_TTL_MINUTES || DEFAULT_TTL_MINUTES);
  const validos = Number.isFinite(minutos) && minutos > 0 ? minutos : DEFAULT_TTL_MINUTES;
  return validos * 60 * 1000;
}

function isRotaPublicaAuth() {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/login' || window.location.pathname === '/auth/callback';
}

export function sessaoSupabaseValidada() {
  return supabaseValidado;
}

export function limparSessaoLocal() {
  supabaseValidado = false;
  try {
    localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new Event('sessao_atualizada'));
  } catch {
    // ignora falha de storage
  }
}

export function salvarSessao(sessao) {
  const agora = Date.now();
  const payload = {
    ...sessao,
    loginAt: agora,
    cacheExpiresAt: agora + getSessionTtlMs()
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  window.dispatchEvent(new Event('sessao_atualizada'));
  return payload;
}

function sincronizarTokenSessao(session) {
  if (!session?.access_token) return;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const atual = JSON.parse(raw);
    const novoExpiresAt = session.expires_at ? session.expires_at * 1000 : atual.expiresAt || null;
    if (atual.token === session.access_token && atual.expiresAt === novoExpiresAt) return;
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        ...atual,
        token: session.access_token,
        expiresAt: novoExpiresAt
      })
    );
  } catch {
    // ignora JSON inválido
  }
}

export async function encerrarSessao(redirecionar = true) {
  if (encerrando) return;
  encerrando = true;
  try {
    limparSessaoLocal();
    await supabase.auth.signOut();
  } catch {
    // ignora erro de rede no signOut para garantir limpeza local
  } finally {
    encerrando = false;
  }
  if (redirecionar && typeof window !== 'undefined' && !isRotaPublicaAuth()) {
    window.location.replace('/login');
  }
}

export function obterSessaoValida() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const sessao = JSON.parse(raw);

    const limite = Number(sessao?.cacheExpiresAt || sessao?.expiresAt || 0);
    if (!limite || Date.now() >= limite) {
      encerrarSessao(false);
      return null;
    }
    return sessao;
  } catch {
    encerrarSessao(false);
    return null;
  }
}

export async function validarSessaoSupabase(redirecionarSeInvalida = false) {
  try {
    const { data, error } = await supabase.auth.getSession();
    const isRetryable =
      error?.name === 'AuthRetryableFetchError' ||
      (typeof error?.status === 'number' && error.status >= 500);
    if (isRetryable) {
      return Boolean(obterSessaoValida());
    }
    if (!data?.session) {
      await encerrarSessao(redirecionarSeInvalida);
      return false;
    }
    sincronizarTokenSessao(data.session);
    supabaseValidado = true;
    return true;
  } catch {
    return Boolean(obterSessaoValida());
  }
}

export function iniciarMonitorSessao() {
  if (monitorIniciado || typeof window === 'undefined') return;
  monitorIniciado = true;

  supabase.auth.onAuthStateChange((event, session) => {
    if (encerrando) return;
    if (event === 'SIGNED_OUT') {
      supabaseValidado = false;
      if (localStorage.getItem(SESSION_KEY)) {
        limparSessaoLocal();
        if (!isRotaPublicaAuth()) {
          window.location.replace('/login');
        }
      }
      return;
    }
    if (event === 'INITIAL_SESSION') {
      if (session) {
        sincronizarTokenSessao(session);
        supabaseValidado = true;
      } else if (!isRotaPublicaAuth() && localStorage.getItem(SESSION_KEY)) {
        limparSessaoLocal();
        window.location.replace('/login');
      }
      return;
    }
    if ((event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') && session) {
      sincronizarTokenSessao(session);
      supabaseValidado = true;
    }
  });

  const checar = async () => {
    if (checando || isRotaPublicaAuth()) return;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const sessao = obterSessaoValida();
    if (!sessao) {
      await encerrarSessao(true);
      return;
    }
    checando = true;
    try {
      await validarSessaoSupabase(true);
    } finally {
      checando = false;
    }
  };

  window.setInterval(checar, 30000);
  window.addEventListener('focus', checar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checar();
  });
}
