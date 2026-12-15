import { supabase } from './supabase';

const SESSION_KEY = 'sessao_operador';
const DEFAULT_TTL_MINUTES = 480; // 8 horas

function getSessionTtlMs() {
  const minutos = Number(import.meta.env.VITE_SESSION_TTL_MINUTES || DEFAULT_TTL_MINUTES);
  const validos = Number.isFinite(minutos) && minutos > 0 ? minutos : DEFAULT_TTL_MINUTES;
  return validos * 60 * 1000;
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

export async function encerrarSessao(redirecionar = true) {
  try {
    localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new Event('sessao_atualizada'));
    await supabase.auth.signOut();
  } catch {
    // ignora erro de rede no signOut para garantir limpeza local
  }
  if (redirecionar && typeof window !== 'undefined' && window.location.pathname !== '/login') {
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

let monitorIniciado = false;

export function iniciarMonitorSessao() {
  if (monitorIniciado || typeof window === 'undefined') return;
  monitorIniciado = true;

  const checar = () => {
    if (window.location.pathname === '/login') return;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const sessao = obterSessaoValida();
    if (!sessao) {
      encerrarSessao(true);
    }
  };

  window.setInterval(checar, 30000);
  window.addEventListener('focus', checar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checar();
  });
}
