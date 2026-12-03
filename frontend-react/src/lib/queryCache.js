const memoryCache = new Map();
const inFlight = new Map();
const STORAGE_PREFIX = 'gf_cache_v2:';

export function getCached(key) {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && mem.expiresAt > now) return mem.data;

  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.expiresAt > now) {
        memoryCache.set(key, parsed);
        return parsed.data;
      }
      sessionStorage.removeItem(STORAGE_PREFIX + key);
    }
  } catch {
    // Ignora quota ou modo privado
  }
  return null;
}

export function setCached(key, data, ttlMs = 60000) {
  const entry = { data, expiresAt: Date.now() + ttlMs };
  memoryCache.set(key, entry);
  try {
    sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Ignora se exceder limite do sessionStorage
  }
  return data;
}

export function invalidateCache(prefix = '') {
  for (const k of Array.from(memoryCache.keys())) {
    if (!prefix || k.startsWith(prefix)) memoryCache.delete(k);
  }
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const storageKey = sessionStorage.key(i);
      if (storageKey && storageKey.startsWith(STORAGE_PREFIX + prefix)) {
        sessionStorage.removeItem(storageKey);
      }
    }
  } catch {
    // Ignora erro de storage
  }
}

export async function cachedFetch(key, fetcher, { ttlMs = 60000, forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const hit = getCached(key);
    if (hit !== null) return hit;
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((result) => {
      setCached(key, result, ttlMs);
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}