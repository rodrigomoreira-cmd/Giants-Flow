import { useEffect, useRef } from 'react';

/**
 * Escuta eventos globais disparados pelo SincronizadorRealtime (App.jsx)
 * e executa o callback de atualização silenciosa apenas quando uma das
 * tabelas monitoradas pela tela sofrer alteração.
 */
export function useRealtimeListener(tabelasMonitoradas, onAtualizar) {
  const callbackRef = useRef(onAtualizar);
  callbackRef.current = onAtualizar;

  const chaveTabelas = Array.isArray(tabelasMonitoradas)
    ? tabelasMonitoradas.join(',')
    : String(tabelasMonitoradas || '');

  useEffect(() => {
    const permitidas = chaveTabelas ? chaveTabelas.split(',') : [];

    const handleSync = (event) => {
      const tabelaAlterada = event?.detail?.tabela;
      if (permitidas.length > 0 && tabelaAlterada && !permitidas.includes(tabelaAlterada)) {
        return;
      }
      if (typeof callbackRef.current === 'function') {
        callbackRef.current(event?.detail);
      }
    };

    window.addEventListener('giants:realtime-sync', handleSync);
    return () => window.removeEventListener('giants:realtime-sync', handleSync);
  }, [chaveTabelas]);
}
