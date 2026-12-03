import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { invalidarCacheApi } from '../services/api';

const TABELAS_CRITICAS = ['fichas', 'propostas', 'mesas', 'auditoria_eventos'];

export function useRealtimeSync(turmaId, onSync) {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  useEffect(() => {
    const channelId = `giants-flow-rt-${turmaId || 'global'}-${Math.random().toString(36).slice(2, 8)}`;
    const channel = supabase.channel(channelId);

    for (const table of TABELAS_CRITICAS) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => {
          invalidarCacheApi();
          if (typeof callbackRef.current === 'function') {
            callbackRef.current(table);
          }
          window.dispatchEvent(new CustomEvent('giants:realtime-update', { detail: { table, turmaId } }));
        }
      );
    }

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [turmaId]);
}
