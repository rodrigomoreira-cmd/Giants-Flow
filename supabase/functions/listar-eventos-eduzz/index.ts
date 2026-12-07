import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS'
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const eduzzToken = Deno.env.get('EDUZZ_API_TOKEN') || '';

    if (!eduzzToken) {
      throw new Error('Secret EDUZZ_API_TOKEN não configurado no Supabase.');
    }

    const headersEduzz = {
      Authorization: `Bearer ${eduzzToken}`,
      Accept: 'application/json'
    };

    let eventosBrutos: any[] = [];
    let fonte = 'blinket';

    // 1. Tenta endpoint oficial de eventos do Blinket / Eduzz
    const respBlinket = await fetch('https://api.eduzz.com/blinket/events?limit=200', {
      headers: headersEduzz
    });

    if (respBlinket.ok) {
      const jsonB = await respBlinket.json();
      eventosBrutos = Array.isArray(jsonB?.data) ? jsonB.data : Array.isArray(jsonB) ? jsonB : [];
    } else {
      // 2. Fallback: lista produtos/eventos da conta MyEduzz
      fonte = 'myeduzz';
      const respProd = await fetch('https://api.eduzz.com/myeduzz/v1/products?limit=200', {
        headers: headersEduzz
      });
      if (!respProd.ok) {
        const txtErr = await respProd.text();
        throw new Error(`Falha ao listar eventos na Eduzz (${respBlinket.status} / ${respProd.status}): ${txtErr.slice(0, 220)}`);
      }
      const jsonP = await respProd.json();
      eventosBrutos = Array.isArray(jsonP?.data) ? jsonP.data : Array.isArray(jsonP) ? jsonP : [];
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    // Verifica quais eventos ja estao cadastrados na tabela turmas
    const { data: turmasExistentes } = await supabase
      .from('turmas')
      .select('id, nome, eduzz_evento_id, ativa')
      .not('eduzz_evento_id', 'is', null);

    const mapaExistentes = new Map(
      (turmasExistentes || []).map((t: any) => [String(t.eduzz_evento_id).trim(), t])
    );

    const eventosNormalizados = eventosBrutos
      .map((ev: any) => {
        const idExt = String(ev.id || ev.eventId || ev.productId || ev.cod || '').trim();
        if (!idExt) return null;

        const titulo = String(ev.title || ev.name || ev.description || `Evento Eduzz #${idExt}`).trim();
        const dataInicio = ev.startDate || ev.start_date || ev.startsAt || ev.date || null;
        const dataFim = ev.endDate || ev.end_date || ev.endsAt || null;
        const statusRaw = String(ev.status || '').toLowerCase();
        const encerrado = ['finished', 'closed', 'canceled', 'encerrado', 'inativo'].includes(statusRaw);
        const turmaVinculada = mapaExistentes.get(idExt) || null;

        return {
          eduzz_evento_id: idExt,
          nome: titulo,
          data_inicio: dataInicio,
          data_fim: dataFim,
          status_raw: ev.status || 'ativo',
          ativa: !encerrado,
          total_inscritos: Number(ev.participantsCount || ev.ticketsCount || ev.salesCount || 0),
          ja_importado: Boolean(turmaVinculada),
          turma_id: turmaVinculada?.id || null
        };
      })
      .filter(Boolean);

    return new Response(
      JSON.stringify({
        ok: true,
        fonte,
        total: eventosNormalizados.length,
        eventos: eventosNormalizados
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err.message || 'Erro ao buscar eventos na API Eduzz' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});