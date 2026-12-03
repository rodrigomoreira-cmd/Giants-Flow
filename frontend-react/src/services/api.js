// Cliente HTTP Centralizado com suporte a Cloudflare Pages (VITE_API_URL),
// deduplicação de GET simultâneos e cache de Egress com invalidação automática em mutações.

const RAW_API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const API_BASE = RAW_API_URL
  ? (RAW_API_URL.endsWith('/api') ? RAW_API_URL : `${RAW_API_URL}/api`)
  : '/api';

const DEFAULT_STALE_MS = 30 * 1000; // 30s de cache compartilhado entre telas
const responseCache = new Map();
const inFlightGets = new Map();

export function invalidarCacheApi(prefixo = '') {
  if (!prefixo) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.includes(prefixo)) responseCache.delete(key);
  }
}

export async function request(endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${API_BASE}${normalizedEndpoint}`;

  // Qualquer mutação limpa o cache em memória para manter consistência imediata
  if (method !== 'GET') {
    invalidarCacheApi();
  }

  const sessaoRaw = localStorage.getItem('sessao_operador');
  let sessao = null;
  try {
    sessao = sessaoRaw ? JSON.parse(sessaoRaw) : null;
  } catch (_) {
    localStorage.removeItem('sessao_operador');
  }
  const token = sessao?.token;
  const cacheKey = `${token ? token.slice(-12) : 'anon'}:${url}`;

  if (method === 'GET' && !options.noCache) {
    const staleMs = typeof options.staleTime === 'number' ? options.staleTime : DEFAULT_STALE_MS;
    const cached = responseCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < staleMs) {
      return cached.data;
    }
    if (inFlightGets.has(cacheKey)) {
      return inFlightGets.get(cacheKey);
    }
  }

  const executarFetch = async () => {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    };

    const response = await fetch(url, {
      ...options,
      method,
      headers
    });

    if (response.status === 401) {
      const isRotaLogin = normalizedEndpoint.includes('/auth/login');
      const jaEstaNoLogin = typeof window !== 'undefined' && window.location.pathname === '/login';

      if (!isRotaLogin) {
        localStorage.removeItem('sessao_operador');
        invalidarCacheApi();
        if (!jaEstaNoLogin && typeof window !== 'undefined') {
          window.location.replace('/login');
        }
        throw new Error('Sessão expirada. Faça login novamente.');
      }
    }

    const text = await response.text();
    let dados;
    try {
      dados = text ? JSON.parse(text) : {};
    } catch (e) {
      console.error('Resposta não-JSON recebida da API:', text);
      throw new Error(`Erro na API (${response.status}): Servidor retornou resposta inválida.`);
    }

    if (!response.ok) {
      throw new Error(dados.error || dados.erro || dados.message || `Erro HTTP ${response.status}`);
    }

    if (method === 'GET' && !options.noCache) {
      responseCache.set(cacheKey, { data: dados, timestamp: Date.now() });
    }

    return dados;
  };

  if (method === 'GET' && !options.noCache) {
    const promessa = executarFetch().finally(() => {
      inFlightGets.delete(cacheKey);
    });
    inFlightGets.set(cacheKey, promessa);
    return promessa;
  }

  return executarFetch();
}

export const api = {
  get: (url, opts = {}) => request(url, { method: 'GET', ...opts }),
  post: (url, body) => request(url, { method: 'POST', body: JSON.stringify(body) }),
  put: (url, body) => request(url, { method: 'PUT', body: JSON.stringify(body) }),
  patch: (url, body = {}) => request(url, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (url) => request(url, { method: 'DELETE' }),
  invalidarCache: invalidarCacheApi
};
export default api;
