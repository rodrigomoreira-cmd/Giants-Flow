import { lazy } from 'react';

const CHAVE_RELOAD = 'giants_chunk_reload_at';
const JANELA_TRAVA_MS = 15000;
let recarregandoAgora = false;

const ehErroDeChunk = (erro) => {
  const msg = String(erro?.message || erro || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|MIME type of "text\/html"|Expected a JavaScript-or-Wasm module script/i.test(
    msg
  );
};

export function tentarRecarregarPorChunk() {
  if (recarregandoAgora) return true;
  try {
    const ultimo = Number(sessionStorage.getItem(CHAVE_RELOAD) || 0);
    const agora = Date.now();
    if (ultimo && agora - ultimo < JANELA_TRAVA_MS) {
      return false;
    }
    sessionStorage.setItem(CHAVE_RELOAD, String(agora));
  } catch (_) {
    // sessionStorage indisponivel: segue com reload
  }
  recarregandoAgora = true;
  window.location.reload();
  return true;
}

export function instalarRecuperacaoDeChunks() {
  if (typeof window === 'undefined') return;

  window.addEventListener('vite:preloadError', () => {
    // Nao chamar event.preventDefault(): impedir o default faz o __vitePreload
    // resolver como undefined e quebrar React.lazy com "reading 'default'".
    tentarRecarregarPorChunk();
  });

  window.addEventListener('unhandledrejection', (event) => {
    if (ehErroDeChunk(event?.reason) && tentarRecarregarPorChunk()) {
      event.preventDefault();
    }
  });
}

export function lazyWithRetry(importFn) {
  return lazy(() =>
    importFn().catch((erro) => {
      if (ehErroDeChunk(erro) && tentarRecarregarPorChunk()) {
        return new Promise(() => {});
      }
      throw erro;
    })
  );
}