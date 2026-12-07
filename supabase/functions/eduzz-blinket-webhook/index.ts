import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-eduzz-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const expectedToken = Deno.env.get('EDUZZ_API_TOKEN') || '';

    const payload = await req.json();
    const tokenRecebido =
      req.headers.get('x-eduzz-token') ||
      payload.eduzz_token ||
      payload.api_key ||
      payload.token ||
      '';

    if (expectedToken && tokenRecebido && tokenRecebido !== expectedToken) {
      return new Response(JSON.stringify({ error: 'Token Eduzz inválido' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    // Identifica o ID do evento ou produto da Eduzz/Blinket
    const eventoExtId = String(
      payload.event_id ||
      payload.evento_id ||
      payload.product_cod ||
      payload.product_id ||
      ''
    ).trim();

    let turmaId: number | null = null;
    if (eventoExtId) {
      const { data: turmaMatch } = await supabase
        .from('turmas')
        .select('id')
        .eq('eduzz_evento_id', eventoExtId)
        .maybeSingle();
      if (turmaMatch?.id) turmaId = Number(turmaMatch.id);
    }

    // Fallback: turma externa ativa mais recente
    if (!turmaId) {
      const { data: turmaFallback } = await supabase
        .from('turmas')
        .select('id')
        .eq('tipo_evento', 'EXTERNO_EDUZZ')
        .eq('ativa', true)
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (turmaFallback?.id) turmaId = Number(turmaFallback.id);
    }

    if (!turmaId) {
      return new Response(JSON.stringify({ error: 'Nenhuma turma EXTERNO_EDUZZ vinculada a este evento.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Suporta tanto payload de ingresso Blinket quanto webhook de venda Orbita
    const listaItens = Array.isArray(payload.tickets) ? payload.tickets : [payload];
    const registros = listaItens.map((item: any, idx: number) => {
      const numIngresso = String(
        item.ticket_number ||
        item.numero_ingresso ||
        item.trans_cod ||
        item.invoice_id ||
        `EDZ-${Date.now()}-${idx}`
      ).trim();

      const statusNum = Number(item.trans_status || 0);
      const statusTexto = item.status_ingresso || item.status || (
        statusNum === 3 ? 'Ativo' :
        [6, 7].includes(statusNum) ? 'Cancelado' :
        'Pendente'
      );

      const checkinDone = Boolean(
        item.checkin ||
        item.checkin_realizado ||
        /realizado|feito|presente|checked/i.test(String(item.checkin_status || ''))
      );

      return {
        turma_id: turmaId,
        participante_nome: String(item.participant_name || item.participante || item.cus_name || 'Participante Eduzz').trim(),
        participante_email: item.participant_email || item.cus_email || null,
        participante_telefone: item.participant_phone || item.cus_cel || item.cus_tel || null,
        participante_documento: item.participant_document || item.cus_taxnumber || null,
        empresa: item.company || item.empresa || item.cus_company || item.cus_name || null,
        numero_ingresso: numIngresso,
        status_ingresso: String(statusTexto),
        tipo_ingresso: item.ticket_type || item.tipo_ingresso || item.product_name || null,
        comprador_nome: item.buyer_name || item.comprador || item.cus_name || null,
        comprador_email: item.buyer_email || item.cus_email || null,
        comprador_documento: item.buyer_document || item.cus_taxnumber || null,
        marcadores: Array.isArray(item.tags) ? item.tags.join('; ') : (item.marcadores || null),
        checkin_realizado: checkinDone,
        checkin_em: checkinDone ? new Date().toISOString() : null,
        dados_extras: item,
        updated_at: new Date().toISOString()
      };
    });

    const { error } = await supabase
      .from('eventos_externos_participantes')
      .upsert(registros, { onConflict: 'turma_id,numero_ingresso' });

    if (error) throw error;

    return new Response(JSON.stringify({ ok: true, sincronizados: registros.length, turmaId }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || 'Erro interno no webhook Eduzz' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});