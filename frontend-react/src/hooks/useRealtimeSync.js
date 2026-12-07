import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { invalidateCache } from '../lib/queryCache';

export function useRealtimeSync(turmaId, onSync, tabelas = ['fichas', 'propostas', 'mesas', 'turmas']) {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  useEffect(() => {
    if (!supabase) return;

    let timer = null;
    const channelName = `gf-realtime-${turmaId || 'global'}`;
    const channel = supabase.channel(channelName);

    for (const tabela of tabelas) {
      const config = { event: '*', schema: 'public', table: tabela };
      // Apenas 'fichas' e 'propostas' possuem a coluna turma_id no banco
      if (turmaId && ['fichas', 'propostas'].includes(tabela)) {
        config.filter = `turma_id=eq.${turmaId}`;
      }

      channel.on('postgres_changes', config, (payload) => {
        // Ignora eco imediato de mutacao local feita nos ultimos 1200ms para evitar recarregamento duplo
        const ultimaMutacaoLocal = Number(window.__gfLastLocalMutationTs || 0);
        if (Date.now() - ultimaMutacaoLocal < 1200) {
          return;
        }

        invalidateCache(tabela);
        if (['fichas', 'propostas', 'mesas'].includes(tabela)) {
          invalidateCache('turmas');
          invalidateCache('warroom');
        }

        clearTimeout(timer);
        timer = setTimeout(() => {
          window.dispatchEvent(new CustomEvent('giants:realtime-sync', { detail: { tabela, payload } }));
          if (typeof callbackRef.current === 'function') {
            callbackRef.current(payload);
          }
        }, 600);
      });
    }

    channel.subscribe();

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [turmaId, tabelas.join(',')]);
}