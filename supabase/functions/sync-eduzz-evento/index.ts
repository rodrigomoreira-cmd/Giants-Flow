import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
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

    const body = await req.json();
    const turmaId = Number(body.turmaId);
    const eduzzEventoId = String(body.eduzzEventoId || '').trim();

    if (!turmaId || !eduzzEventoId) {
      throw new Error('Informe turmaId e o ID do Evento/Produto na Eduzz.');
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    // Consulta API MyEduzz / Blinket (suporta endpoint de participantes de evento e fallback de vendas)
    let itensBrutos: any[] = [];
    const respEvento = await fetch(
      `https://api.eduzz.com/blinket/events/${encodeURIComponent(eduzzEventoId)}/participants?limit=500`,
      {
        headers: {
          Authorization: `Bearer ${eduzzToken}`,
          Accept: 'application/json'
        }
      }
    );

    if (respEvento.ok) {
      const jsonEv = await respEvento.json();
      itensBrutos = Array.isArray(jsonEv?.data) ? jsonEv.data : Array.isArray(jsonEv) ? jsonEv : [];
    } else {
      // Fallback para endpoint de vendas/faturas da API Eduzz
      const respSales = await fetch(
        `https://api.eduzz.com/myeduzz/v1/sales?productId=${encodeURIComponent(eduzzEventoId)}&limit=500`,
        {
          headers: {
            Authorization: `Bearer ${eduzzToken}`,
            Accept: 'application/json'
          }
        }
      );
      if (!respSales.ok) {
        const txtErr = await respSales.text();
        throw new Error(`Falha na API Eduzz (${respSales.status}): ${txtErr.slice(0, 200)}`);
      }
      const jsonSales = await respSales.json();
      itensBrutos = Array.isArray(jsonSales?.data) ? jsonSales.data : Array.isArray(jsonSales) ? jsonSales : [];
    }

    if (itensBrutos.length === 0) {
      return new Response(JSON.stringify({ ok: true, sincronizados: 0, mensagem: 'Nenhum participante retornado pela API Eduzz.' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const lote = itensBrutos.map((item: any, idx: number) => {
      const numIngresso = String(
        item.ticketNumber ||
        item.ticket_number ||
        item.code ||
        item.id ||
        `EDZ-${eduzzEventoId}-${idx + 1}`
      ).trim();

      const checkinDone = Boolean(item.checkedIn || item.checkin || item.checked_in_at);

      return {
        turma_id: turmaId,
        participante_nome: String(item.name || item.participant?.name || item.buyer?.name || 'Participante Eduzz').trim(),
        participante_email: item.email || item.participant?.email || item.buyer?.email || null,
        participante_telefone: item.phone || item.cellphone || item.participant?.phone || item.buyer?.phone || null,
        participante_documento: item.document || item.taxNumber || item.participant?.document || item.buyer?.document || null,
        empresa: item.company || item.buyer?.company || item.buyer?.name || item.name || null,
        numero_ingresso: numIngresso,
        status_ingresso: String(item.status || 'Ativo'),
        tipo_ingresso: item.ticketType?.name || item.ticket_type || item.product?.name || null,
        comprador_nome: item.buyer?.name || item.buyerName || item.name || null,
        comprador_email: item.buyer?.email || item.buyerEmail || null,
        comprador_documento: item.buyer?.document || item.buyerDocument || null,
        marcadores: Array.isArray(item.tags) ? item.tags.join('; ') : (item.tags || null),
        checkin_realizado: checkinDone,
        checkin_em: checkinDone ? (item.checked_in_at || new Date().toISOString()) : null,
        dados_extras: item,
        updated_at: new Date().toISOString()
      };
    });

    const { error } = await supabase
      .from('eventos_externos_participantes')
      .upsert(lote, { onConflict: 'turma_id,numero_ingresso' });

    if (error) throw error;

    return new Response(JSON.stringify({ ok: true, sincronizados: lote.length }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || 'Erro ao sincronizar API Eduzz' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});