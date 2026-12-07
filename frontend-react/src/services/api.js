import { interpretarBaseImportacao, soDigitos } from '../domain/importador-base';
import { cachedFetch, invalidateCache } from '../lib/queryCache';
import { supabase } from '../lib/supabase';
import {
  gerarChaveEmpresa,
  sanitizarNomeEmpresa
} from '../domain/empresa-engine';
import { calcularResumoProposta } from '../domain/proposta-engine';
import { consolidarWarRoom } from '../domain/warroom-engine';

const DEFAULT_STALE_MS = 20 * 1000;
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

function getOperadorAtual() {
  try {
    const raw = localStorage.getItem('sessao_operador');
    const sessao = raw ? JSON.parse(raw) : null;
    const u = sessao?.usuario || sessao || {};
    return {
      id: u.id || null,
      nome: u.nome || u.email || 'Operador',
      papel: String(u.papel || 'OPERADOR').toUpperCase()
    };
  } catch (_) {
    return { id: null, nome: 'Operador', papel: 'OPERADOR' };
  }
}

async function registrarAuditoriaSb({ turmaId = null, fichaId = null, empresa = null, cnpj = null, acao, detalhes = null }) {
  try {
    const op = getOperadorAtual();
    await supabase.from('auditoria_eventos').insert({
      turma_id: turmaId ? Number(turmaId) : null,
      ficha_id: fichaId ? Number(fichaId) : null,
      empresa,
      cnpj,
      acao,
      detalhes,
      usuario_id: op.id ? Number(op.id) : null,
      usuario_nome: op.nome,
      usuario_papel: op.papel
    });
  } catch (err) {
    console.warn('Auditoria não-bloqueante:', err.message);
  }
}

function parseEndpoint(endpoint) {
  const clean = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const [pathRaw, queryRaw] = clean.split('?');
  const path = pathRaw.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(queryRaw || '');
  return { path, params };
}

async function buscarMesmaEmpresaNaTurma(fichaBase) {
  if (!fichaBase?.turma_id) return [fichaBase.id];
  const { data } = await supabase
    .from('vw_fichas_operacao')
    .select('id, empresa, cnpj, cpf_cnpj, membro_giants, origem')
    .eq('turma_id', fichaBase.turma_id);

  if (!Array.isArray(data) || data.length === 0) return [fichaBase.id];
  const chaveAlvo = gerarChaveEmpresa(fichaBase);
  if (chaveAlvo.startsWith('id:') || chaveAlvo.startsWith('giants:')) return [fichaBase.id];

  const ids = data.filter((r) => gerarChaveEmpresa(r) === chaveAlvo).map((r) => r.id);
  return ids.length > 0 ? ids : [fichaBase.id];
}

// Consulta projetada na view leve vw_fichas_operacao (Egress mínimo: sem Base64)
const COLS_VW_FICHAS_OPERACAO = [
  'id', 'turma_id', 'nome_participante', 'nome_cracha', 'empresa',
  'cpf_cnpj', 'cnpj', 'telefone', 'whatsapp', 'email', 'cargo',
  'origem', 'status', 'etapa_funil', 'almoco_pago', 'cortesia_almoco',
  'atendimento_sem_almoco', 'membro_giants', 'valor_almoco', 'mesa_alocada',
  'assento_alocado', 'entrevistador_id', 'entrevistadores_ids', 'valor_negociado',
  'desconto_concedido', 'cashback', 'cv_cartao', 'faturamento',
  'numero_colaboradores', 'nicho', 'cidade', 'estado',
  'historico_produtos_elegiveis', 'valor_investido_pac_ae', 'cashback_upgrade_90_pct',
  'ficha_fechada', 'fechada_em', 'status_aprovacao', 'analise_credito_status',
  'status_serasa_codigo', 'status_serasa_texto', 'parecer_financeiro',
  'aprovacao_comercial_status', 'aprovacao_comercial_por', 'aprovacao_comercial_por_nome',
  'aprovacao_comercial_em', 'aprovacao_comercial_parecer', 'motivos_alcada_json',
  'momento_aplicacao', 'captador_id', 'created_at', 'updated_at',
  'dados_proposta_leve', 'tem_comprovante'
].join(', ');

let _cacheUsuariosAtivos = { ts: 0, promise: null, data: null };
async function buscarUsuariosAtivosCache(ttlMs = 60000) {
  const agora = Date.now();
  if (_cacheUsuariosAtivos.data && (agora - _cacheUsuariosAtivos.ts) < ttlMs) {
    return { data: _cacheUsuariosAtivos.data, error: null };
  }
  if (_cacheUsuariosAtivos.promise) return _cacheUsuariosAtivos.promise;
  _cacheUsuariosAtivos.promise = supabase
    .from('usuarios')
    .select('id, nome, email, papel, ativo')
    .eq('ativo', true)
    .order('nome')
    .then((res) => {
      if (!res.error && Array.isArray(res.data)) {
        _cacheUsuariosAtivos = { ts: Date.now(), promise: null, data: res.data };
      } else {
        _cacheUsuariosAtivos.promise = null;
      }
      return res;
    });
  return _cacheUsuariosAtivos.promise;
}

const inFlightFichasTurma = new Map();

function resolverTurmaAtivaFallback(turmaId) {
  if (turmaId && Number(turmaId) > 0) return Number(turmaId);
  if (typeof localStorage !== 'undefined') {
    const salva = Number(localStorage.getItem('turma_ativa_id') || 0);
    if (salva > 0) return salva;
  }
  return 0;
}

async function buscarTodasFichasPorTurma(turmaId, permitirGlobal = false, forceRefresh = false) {
  const tIdResolvido = permitirGlobal ? Number(turmaId || 0) : resolverTurmaAtivaFallback(turmaId);
  if (!permitirGlobal && !tIdResolvido) return [];

  const chave = permitirGlobal && !tIdResolvido ? 'fichas:all' : `fichas:turma:${tIdResolvido}`;
  return cachedFetch(
    chave,
    () => _buscarTodasFichasPorTurmaInterno(tIdResolvido || null),
    { ttlMs: 20000, forceRefresh }
  );
}

async function _buscarTodasFichasPorTurmaInterno(turmaId) {
  const pageSize = 1000;
  let from = 0;
  let todas = [];

  while (true) {
    let query = supabase
      .from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (turmaId) {
      query = query.eq('turma_id', Number(turmaId));
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;

    const normalizadas = data.map((row) => ({
      ...row,
      dados_proposta: row.dados_proposta_leve ?? null
    }));

    todas = todas.concat(normalizadas);
    if (data.length < pageSize || !turmaId) break;
    from += pageSize;
  }

  return todas;
}

async function listarTurmasComContagem(forceRefresh = false) {
  return cachedFetch(
    'turmas:resumo',
    async () => {
      const { data, error } = await supabase.rpc('get_turmas_resumo');
      if (error) throw new Error(error.message);
      return data || [];
    },
    { ttlMs: 120000, forceRefresh }
  );
}

async function listarPropostasFinanceiro(turmaIdRaw) {
  const turmaId = resolverTurmaAtivaFallback(turmaIdRaw);
  if (!turmaId) return [];
  let qFichas = supabase
    .from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO)
    .not('etapa_funil', 'in', '("decisao_futura","nao_fechou","cancelado")')
    .order('updated_at', { ascending: false, nullsFirst: false });

  if (turmaId) qFichas = qFichas.eq('turma_id', Number(turmaId));

  let qProps = supabase.from('propostas').select('id, aplicacao_id, produto_id, valor_total, valor_entrada, cashback, metodo_pagamento, forma_pagamento, quantidade_parcelas, valor_parcela, status, created_at, fechado_em, condicoes_especiais, desconto_aplicado, valor_original, valor, turma_id').order('id', { ascending: false });
  if (turmaId) qProps = qProps.eq('turma_id', Number(turmaId));

  const [{ data: fichas, error: errF }, { data: propostas }, { data: produtos }] = await Promise.all([
    qFichas,
    qProps,
    supabase.from('produtos').select('id, nome, categoria')
  ]);

  if (errF) throw new Error(errF.message);

  const propPorFicha = new Map();
  for (const p of propostas || []) {
    const fichaId = Number(p.aplicacao_id || 0);
    if (fichaId && !propPorFicha.has(fichaId)) {
      propPorFicha.set(fichaId, p);
    }
  }
  const analisePorProp = new Map();
  const prodPorId = new Map((produtos || []).map((pr) => [pr.id, pr]));

  const elegiveis = (fichas || []).filter((f) => {
    if (!f.ficha_fechada) return false;
    const p = propPorFicha.get(f.id);
    return (
      f.dados_proposta_leve !== null ||
      Boolean(p) ||
      ['aguardando_aprovacao', 'fechamento', 'concluido'].includes(String(f.etapa_funil || '').toLowerCase())
    );
  });

  const enriquecidas = elegiveis.map((f) => {
    const p = propPorFicha.get(f.id) || null;
    const af = p ? analisePorProp.get(p.id) || null : null;
    const dpRaw = f.dados_proposta_leve && typeof f.dados_proposta_leve === 'object' ? { ...f.dados_proposta_leve } : null;

    if (dpRaw && Array.isArray(dpRaw.pagamentosEntrada)) {
      dpRaw.pagamentosEntrada = dpRaw.pagamentosEntrada.map((elem) => {
        if (elem && typeof elem === 'object' && elem.comprovante) {
          const { comprovante, ...resto } = elem;
          return { ...resto, temComprovante: true, comprovanteNome: comprovante.nome || 'comprovante' };
        }
        return elem;
      });
    }

    const prodObj = prodPorId.get(Number(p?.produto_id || dpRaw?.produtoId));
    const produtoNome = dpRaw?.produtoNome || prodObj?.nome || (Number(p?.valor_total || f.valor_negociado || 0) > 0 && Number(p?.valor_total || f.valor_negociado || 0) < 60000 ? 'Acelerador Empresarial (AE)' : 'GIANTS');
    const categoriaInferida =
      dpRaw?.categoriaProduto ||
      prodObj?.categoria ||
      (String(produtoNome).toUpperCase().includes('PAC')
        ? 'PAC'
        : String(produtoNome).toUpperCase().includes('AE') || String(produtoNome).toUpperCase().includes('ACELERADOR')
        ? 'AE'
        : 'GIANTS');

    return {
      ...f,
      dados_proposta: dpRaw,
      proposta_real_id: p?.id || null,
      proposta_valor_total: p?.valor_total ?? null,
      proposta_valor_entrada: p?.valor_entrada ?? null,
      proposta_cashback: p?.cashback ?? null,
      proposta_desconto: p?.desconto_aplicado ?? null,
      proposta_parcelas: p?.quantidade_parcelas ?? null,
      proposta_valor_parcela: p?.valor_parcela ?? null,
      proposta_metodo_pagamento: p?.metodo_pagamento ?? null,
      af_status_serasa: af?.status_serasa ?? null,
      af_decisao_financeiro: af?.decisao_financeiro ?? null,
      af_parecer: af?.parecer ?? null,
      af_score_serasa: af?.score_serasa ?? null,
      af_motivo_recusa: af?.motivo_recusa ?? null,
      af_observacoes_auditoria: af?.observacoes_auditoria ?? null,
      produto_nome: produtoNome,
      produto_categoria: categoriaInferida,
      chave_empresa: gerarChaveEmpresa(f)
    };
  });

  const grupos = new Map();
  for (const item of enriquecidas) {
    const k = `${item.turma_id || 0}:${item.chave_empresa}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(item);
  }

  const resultado = [];
  for (const lista of grupos.values()) {
    lista.sort((a, b) => {
      const aTem = a.dados_proposta || a.proposta_real_id ? 0 : 1;
      const bTem = b.dados_proposta || b.proposta_real_id ? 0 : 1;
      if (aTem !== bTem) return aTem - bTem;
      return Number(b.valor_negociado || 0) - Number(a.valor_negociado || 0);
    });
    const principal = lista[0];
    resultado.push({
      ...principal,
      socios_empresa: lista.map((s) => ({ id: s.id, nome: s.nome_participante, cargo: s.cargo }))
    });
  }

  resultado.sort((a, b) => {
    const aPend = (a.status_aprovacao || 'pendente') === 'pendente' ? 0 : 1;
    const bPend = (b.status_aprovacao || 'pendente') === 'pendente' ? 0 : 1;
    if (aPend !== bPend) return aPend - bPend;
    return new Date(b.updated_at || 0) - new Date(a.updated_at || 0);
  });

  return resultado;
}

async function montarResumoWarRoom(turmaId) {
  const tId = Number(turmaId || 1491);
  const [{ data: turma }, fichas, { data: propostas }, { data: produtos }, { data: auditoria }] = await Promise.all([
    supabase.from('turmas').select('id, nome, data_inicio, meta_caixa, meta_competencia').or('data_inicio.gte.2026-12-01T00:00:00-03:00,and(data_inicio.is.null,ativa.eq.true)').eq('id', tId).maybeSingle(),
    buscarTodasFichasPorTurma(tId),
    supabase.from('propostas').select('id, aplicacao_id, produto_id, valor_total, valor_entrada, cashback, metodo_pagamento, forma_pagamento, quantidade_parcelas, valor_parcela, status, created_at, fechado_em, condicoes_especiais, desconto_aplicado, valor_original, valor, turma_id').eq('turma_id', tId).order('id', { ascending: false }),
    supabase.from('produtos').select('id, nome, categoria'),
    supabase
      .from('auditoria_eventos')
      .select('id, turma_id, ficha_id, empresa, cnpj, acao, detalhes, usuario_nome, usuario_papel, created_at')
      .or(`turma_id.eq.${tId},turma_id.is.null`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(40)
  ]);

  return consolidarWarRoom({
    turmaId: tId,
    turma,
    fichas,
    propostas: propostas || [],
    produtos: produtos || [],
    auditoria: auditoria || []
  });
}

function normalizarNumeroMesaVisual(valor) {
  if (valor == null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n >= 1000 ? n % 1000 : n;
}

async function sincronizarMesasValidasDaTurma(turmaId, fichas) {
  const tId = Number(turmaId || 0);
  if (!tId || !Array.isArray(fichas) || fichas.length === 0) return fichas;

  const baseTurma = tId * 1000;
  const { data: mesasTurma } = await supabase
    .from('mesas')
    .select('numero')
    .gte('numero', baseTurma)
    .lt('numero', baseTurma + 1000);

  const numsValidos = new Set(
    (mesasTurma || []).map((m) => normalizarNumeroMesaVisual(m.numero)).filter(Boolean)
  );

  const idsOrfaos = [];
  for (const f of fichas) {
    if (f.mesa_alocada != null) {
      const mVis = normalizarNumeroMesaVisual(f.mesa_alocada);
      if (!mVis || !numsValidos.has(mVis)) {
        f.mesa_alocada = null;
        f.assento_alocado = null;
        idsOrfaos.push(f.id);
      } else {
        f.mesa_alocada = mVis;
      }
    }
  }

  if (idsOrfaos.length > 0) {
    await supabase
      .from('fichas')
      .update({ mesa_alocada: null, assento_alocado: null })
      .in('id', idsOrfaos);
  }

  return fichas;
}

async function rotearSupabase(method, endpoint, body) {
  const { path, params } = parseEndpoint(endpoint);

  // ================= AUTH =================
  if (method === 'POST' && path === '/auth/logout') {
    await supabase.auth.signOut();
    localStorage.removeItem('sessao_operador');
    return { ok: true };
  }

  // ================= TURMAS =================
  if (method === 'POST' && /^\/turmas\/\d+\/importar-base$/.test(path)) {
    const turmaId = Number(path.split('/')[2]);
    const conteudo = String(body?.conteudo || '');
    const interpretado = interpretarBaseImportacao(conteudo);
    const itens = interpretado.registros || [];

    if (!turmaId || itens.length === 0) {
      throw new Error('Nenhum participante válido encontrado para importar nesta turma.');
    }

    const inicioExec = new Date().toISOString();

    try {
      const { data: turmaInfo } = await supabase
        .from('turmas')
        .select('id, tipo_evento')
        .eq('id', turmaId)
        .maybeSingle();

      const usarTabelaEventosExternos =
        String(turmaInfo?.tipo_evento || '').toUpperCase() === 'EXTERNO_EDUZZ' ||
        Boolean(interpretado.isEventoExternoEduzz);

      if (usarTabelaEventosExternos) {
        const { data: existentesExt } = await supabase
          .from('eventos_externos_participantes')
          .select('id, chave_unica, checkin_realizado, checkin_em')
          .eq('turma_id', turmaId);

        const mapaExistentes = new Map(
          (existentesExt || []).map((r) => [String(r.chave_unica || ''), r])
        );

        const mapaLote = new Map();
        let inseridosCount = 0;
        let atualizadosCount = 0;

        itens.forEach((item, idx) => {
          const numIngresso = String(item.numero_ingresso || item.inscricao_externa_id || '').trim();
          const emailNorm = String(item.email || '').trim().toLowerCase();
          const docNorm = String(item.cpf_cnpj || item.cnpj || item.cpf || '').replace(/\D+/g, '');
          const nomeNorm = String(item.nome_participante || '').trim().toLowerCase();

          const chaveUnica =
            numIngresso ||
            emailNorm ||
            docNorm ||
            (nomeNorm ? `nome:${nomeNorm}` : `EXT-${turmaId}-${idx + 1}`);

          const jaExiste = mapaExistentes.get(chaveUnica);
          if (!mapaLote.has(chaveUnica)) {
            if (jaExiste) atualizadosCount += 1;
            else inseridosCount += 1;
          }

          const checkinFinal = Boolean(jaExiste?.checkin_realizado) || Boolean(item.checkin_realizado);
          const checkinEmFinal = jaExiste?.checkin_realizado
            ? jaExiste.checkin_em
            : item.checkin_realizado
            ? new Date().toISOString()
            : null;

          mapaLote.set(chaveUnica, {
            turma_id: turmaId,
            chave_unica: chaveUnica,
            participante_nome: item.nome_participante,
            participante_email: emailNorm || null,
            participante_telefone: item.whatsapp || item.telefone || null,
            participante_documento: docNorm || null,
            empresa: item.empresa,
            numero_ingresso: numIngresso || null,
            status_ingresso: item.status_ingresso || 'Ativo',
            tipo_ingresso: item.tipo_ingresso || null,
            comprador_nome: item.comprador_nome || null,
            marcadores: item.marcadores || null,
            checkin_realizado: checkinFinal,
            checkin_em: checkinEmFinal,
            updated_at: new Date().toISOString()
          });
        });

        const loteExterno = Array.from(mapaLote.values());
        const chunkExt = 200;
        let processadosExt = 0;

        for (let i = 0; i < loteExterno.length; i += chunkExt) {
          const slice = loteExterno.slice(i, i + chunkExt);
          const { data: upserted, error: errExt } = await supabase
            .from('eventos_externos_participantes')
            .upsert(slice, { onConflict: 'turma_id,chave_unica' })
            .select('id');
          if (errExt) throw new Error(errExt.message);
          processadosExt += (upserted || []).length;
        }

        await registrarAuditoriaSb({
          turmaId,
          acao: 'IMPORTAR_EVENTO_EXTERNO_EDUZZ',
          detalhes: `Carga Eduzz/Blinket na turma #${turmaId}: ${inseridosCount} novo(s), ${atualizadosCount} atualizado(s) sem duplicar.`
        });

        await supabase.from('sync_health_status').upsert({
          job_name: 'importador_base_turma',
          ultima_execucao: new Date().toISOString(),
          ultimo_sucesso: new Date().toISOString(),
          status: 'ok',
          verificadas: itens.length,
          atualizadas: processadosExt,
          falhas_consecutivas: 0,
          ultimo_erro: null,
          updated_at: new Date().toISOString()
        });

        invalidateCache('fichas');
        invalidateCache('turmas');
        invalidateCache('warroom');

        return {
          ok: true,
          modo: 'EXTERNO_EDUZZ',
          inseridos: inseridosCount, atualizados: atualizadosCount,
          totalProcessados: itens.length,
          empresasUnicas: interpretado.resumo.empresasUnicas,
          sociosAgrupados: interpretado.resumo.sociosAgrupados
        };
      }

      // 1 unica consulta leve das fichas existentes na turma para deduplicacao idempotente
      const { data: existentes, error: errEx } = await supabase
        .from('fichas')
        .select('id, inscricao_externa_id, cpf, email, cnpj, cpf_cnpj, nome_participante')
        .eq('turma_id', turmaId);
      if (errEx) throw new Error(errEx.message);

      const porInscricao = new Map();
      const porCpf = new Map();
      const porEmail = new Map();
      const porNomeDoc = new Map();

      for (const f of existentes || []) {
        if (f.inscricao_externa_id) porInscricao.set(String(f.inscricao_externa_id).trim(), f);
        const cpfD = soDigitos(f.cpf);
        if (cpfD) porCpf.set(cpfD, f);
        if (f.email) porEmail.set(String(f.email).trim().toLowerCase(), f);
        const docD = soDigitos(f.cnpj || f.cpf_cnpj);
        const chaveND = `${String(f.nome_participante || '').trim().toLowerCase()}|${docD}`;
        porNomeDoc.set(chaveND, f);
      }

      const paraInserir = [];
      const paraAtualizar = [];

      for (const item of itens) {
        const cpfD = soDigitos(item.cpf);
        const emailL = item.email ? String(item.email).trim().toLowerCase() : '';
        const docD = soDigitos(item.cnpj || item.cpf_cnpj);
        const chaveND = `${String(item.nome_participante || '').trim().toLowerCase()}|${docD}`;

        const matchExistente =
          (item.inscricao_externa_id && porInscricao.get(item.inscricao_externa_id)) ||
          (cpfD && porCpf.get(cpfD)) ||
          (emailL && porEmail.get(emailL)) ||
          porNomeDoc.get(chaveND) ||
          null;

        if (matchExistente) {
          paraAtualizar.push({ id: matchExistente.id, item });
        } else {
          paraInserir.push({
            turma_id: turmaId,
            nome_participante: item.nome_participante,
            nome_cracha: item.nome_cracha,
            empresa: item.empresa,
            nome_fantasia: item.nome_fantasia,
            cnpj: item.cnpj,
            cpf: item.cpf,
            cpf_cnpj: item.cpf_cnpj,
            telefone: item.telefone,
            whatsapp: item.whatsapp,
            email: item.email,
            cargo: item.cargo,
            faturamento: item.faturamento,
            numero_colaboradores: item.numero_colaboradores,
            nicho: item.nicho,
            cidade: item.cidade,
            estado: item.estado,
            membro_giants: item.membro_giants,
            almoco_pago: item.almoco_pago,
            cortesia_almoco: item.cortesia_almoco,
            valor_almoco: item.valor_almoco,
            cashback: item.cashback,
            valor_investido_pac_ae: item.valor_investido_pac_ae,
            inscricao_externa_id: item.inscricao_externa_id,
            origem: item.origem,
            etapa_funil: 'ficha_preenchida',
            status: 'ativo'
          });
        }
      }

      let inseridosCount = 0;
      const chunkSize = 200;

      for (let i = 0; i < paraInserir.length; i += chunkSize) {
        const lote = paraInserir.slice(i, i + chunkSize);
        const { data: insertedRows, error: errIns } = await supabase
          .from('fichas')
          .insert(lote)
          .select('id');
        if (errIns) throw new Error(errIns.message);
        inseridosCount += (insertedRows || []).length;
      }

      let atualizadosCount = 0;
      for (const { id, item } of paraAtualizar) {
        const patch = {
          nome_participante: item.nome_participante,
          nome_cracha: item.nome_cracha,
          empresa: item.empresa,
          nome_fantasia: item.nome_fantasia,
          cnpj: item.cnpj,
          cpf: item.cpf,
          cpf_cnpj: item.cpf_cnpj,
          telefone: item.telefone,
          whatsapp: item.whatsapp,
          email: item.email,
          cargo: item.cargo,
          faturamento: item.faturamento,
          numero_colaboradores: item.numero_colaboradores,
          nicho: item.nicho,
          cidade: item.cidade,
          estado: item.estado,
          membro_giants: item.membro_giants,
          almoco_pago: item.almoco_pago,
          cortesia_almoco: item.cortesia_almoco,
          valor_almoco: item.valor_almoco,
          cashback: item.cashback,
          valor_investido_pac_ae: item.valor_investido_pac_ae,
          inscricao_externa_id: item.inscricao_externa_id
        };
        const { error: errUpd } = await supabase.from('fichas').update(patch).eq('id', id);
        if (!errUpd) atualizadosCount += 1;
      }

      await registrarAuditoriaSb({
        turmaId,
        acao: 'IMPORTAR_BASE_TURMA',
        detalhes: `Importacao concluida na turma #${turmaId}: ${inseridosCount} novo(s), ${atualizadosCount} atualizado(s), ${interpretado.resumo.empresasUnicas} empresa(s)`
      });

      await supabase.from('sync_health_status').upsert({
        job_name: 'importador_base_turma',
        ultima_execucao: new Date().toISOString(),
        ultimo_sucesso: new Date().toISOString(),
        status: 'ok',
        verificadas: itens.length,
        atualizadas: inseridosCount + atualizadosCount,
        falhas_consecutivas: 0,
        ultimo_erro: null,
        updated_at: new Date().toISOString()
      });

      invalidateCache('fichas');
      invalidateCache('turmas');
      invalidateCache('warroom');

      return {
        ok: true,
        inseridos: inseridosCount,
        atualizados: atualizadosCount,
        totalProcessados: itens.length,
        empresasUnicas: interpretado.resumo.empresasUnicas,
        sociosAgrupados: interpretado.resumo.sociosAgrupados
      };
    } catch (err) {
      const { data: prevHealth } = await supabase
        .from('sync_health_status')
        .select('falhas_consecutivas')
        .eq('job_name', 'importador_base_turma')
        .maybeSingle();

      const falhas = Number(prevHealth?.falhas_consecutivas || 0) + 1;

      await supabase.from('sync_health_status').upsert({
        job_name: 'importador_base_turma',
        ultima_execucao: new Date().toISOString(),
        status: 'erro',
        verificadas: itens.length,
        atualizadas: 0,
        falhas_consecutivas: falhas,
        ultimo_erro: err.message,
        updated_at: new Date().toISOString()
      });
      throw err;
    }
  }

  if (method === 'GET' && path === '/sync-health') {
    const { data, error } = await supabase
      .from('sync_health_status')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) return [];
    return data || [];
  }

  if (method === 'GET' && path === '/eduzz/eventos') {
    const { data, error } = await supabase.functions.invoke('listar-eventos-eduzz', {
      body: {}
    });
    if (error) {
      let detalhe = error.message || 'Falha ao chamar função listar-eventos-eduzz.';
      try {
        const ctxBody = await error.context?.json?.();
        if (ctxBody?.error) detalhe = ctxBody.error;
      } catch {}
      throw new Error(detalhe);
    }
    if (data?.ok === false || data?.error) throw new Error(data?.error || 'Erro desconhecido na Eduzz.');
    return data;
  }

  if (method === 'POST' && path === '/eduzz/importar-eventos') {
    const eventosSelecionados = Array.isArray(body?.eventos) ? body.eventos : [];
    const sincronizarAlunos = Boolean(body?.sincronizarAlunos);
    if (eventosSelecionados.length === 0) {
      throw new Error('Selecione ao menos um evento da Eduzz para importar.');
    }

    const criadas = [];
    for (const ev of eventosSelecionados) {
      const eduzzId = String(ev.eduzz_evento_id || '').trim();
      if (!eduzzId) continue;

      const { data: existente } = await supabase
        .from('turmas')
        .select('id')
        .eq('eduzz_evento_id', eduzzId)
        .maybeSingle();

      let turmaId = existente?.id || null;

      if (turmaId) {
        await supabase
          .from('turmas')
          .update({
            nome: ev.nome,
            data_inicio: ev.data_inicio || null,
            data_fim: ev.data_fim || null,
            tipo_evento: 'EXTERNO_EDUZZ',
            origem_externa: 'EDUZZ_BLINKET'
          })
          .eq('id', turmaId);
      } else {
        const { data: nova, error: errIns } = await supabase
          .from('turmas')
          .insert({
            codigo: `EDZ-${eduzzId}`,
            nome: ev.nome,
            data_inicio: ev.data_inicio || null,
            data_fim: ev.data_fim || null,
            status_evento: ev.ativa ? 'AO_VIVO' : 'ENCERRADA',
            ativa: Boolean(ev.ativa),
            tipo_evento: 'EXTERNO_EDUZZ',
            origem_externa: 'EDUZZ_BLINKET',
            eduzz_evento_id: eduzzId,
            qtd_mesas: 40
          })
          .select('id')
          .single();
        if (errIns) throw new Error(errIns.message);
        turmaId = nova.id;
      }

      let qtdAlunos = 0;
      if (sincronizarAlunos && turmaId) {
        const { data: syncRes } = await supabase.functions.invoke('sync-eduzz-evento', {
          body: { turmaId, eduzzEventoId: eduzzId }
        });
        qtdAlunos = Number(syncRes?.sincronizados || 0);
      }

      criadas.push({ turmaId, eduzzEventoId: eduzzId, qtdAlunos });
    }

    invalidateCache('turmas');
    invalidateCache('fichas');
    invalidateCache('warroom');

    return { ok: true, totalImportados: criadas.length, detalhes: criadas };
  }

  if (method === 'POST' && /^\/turmas\/\d+\/sincronizar-eduzz$/.test(path)) {
    const turmaId = Number(path.split('/')[2]);
    const { data, error } = await supabase.functions.invoke('sync-eduzz-evento', {
      body: { turmaId, eduzzEventoId: body.eduzzEventoId }
    });
    if (error) throw new Error(error.message || 'Falha ao chamar função sync-eduzz-evento.');
    if (data?.error) throw new Error(data.error);

    invalidateCache('fichas');
    invalidateCache('turmas');
    invalidateCache('warroom');
    return data;
  }

  if (method === 'GET' && path === '/turmas') {
    return listarTurmasComContagem();
  }
  if (method === 'POST' && path === '/turmas') {
    const { data, error } = await supabase
      .from('turmas')
      .insert({
        nome: body.nome,
        codigo: body.codigo || null,
        ativa: body.ativa !== false,
        status_evento: body.status_evento || (body.ativa !== false ? 'ATIVO' : 'ENCERRADO'),
        data_inicio: body.data_inicio || null,
        data_fim: body.data_fim || null,
        tipo_evento: body.tipo_evento || 'INTERNO',
        origem_externa: body.tipo_evento === 'EXTERNO_EDUZZ' ? 'EDUZZ_BLINKET' : null,
        eduzz_evento_id: body.eduzz_evento_id ? String(body.eduzz_evento_id).trim() : null,
        qtd_mesas: Number(body.qtd_mesas || 15),
        meta_caixa: Number(body.meta_caixa || 0),
        meta_competencia: Number(body.meta_competencia || 0)
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'PUT' && /^\/turmas\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data, error } = await supabase
      .from('turmas')
      .update({
        nome: body.nome,
        codigo: body.codigo || null,
        ativa: body.ativa,
        status_evento: body.status_evento,
        data_inicio: body.data_inicio || null,
        data_fim: body.data_fim || null,
        tipo_evento: body.tipo_evento || 'INTERNO',
        origem_externa: body.tipo_evento === 'EXTERNO_EDUZZ' ? 'EDUZZ_BLINKET' : null,
        eduzz_evento_id: body.eduzz_evento_id ? String(body.eduzz_evento_id).trim() : null,
        tipo_evento: body.tipo_evento || 'INTERNO',
        origem_externa: body.tipo_evento === 'EXTERNO_EDUZZ' ? 'EDUZZ_BLINKET' : null,
        eduzz_evento_id: body.eduzz_evento_id ? String(body.eduzz_evento_id).trim() : null,
        qtd_mesas: Number(body.qtd_mesas || 15),
        meta_caixa: Number(body.meta_caixa || 0),
        meta_competencia: Number(body.meta_competencia || 0),
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'PATCH' && /^\/turmas\/\d+\/status$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data, error } = await supabase
      .from('turmas')
      .update({
        ativa: Boolean(body.ativa),
        status_evento: body.status_evento || (body.ativa ? 'ATIVO' : 'ENCERRADO'),
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'DELETE' && /^\/turmas\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { count } = await supabase.from('vw_fichas_operacao').select('id', { count: 'exact', head: true }).eq('turma_id', id);
    if ((count || 0) > 0) {
      throw new Error(`Não é possível excluir: existem ${count} fichas vinculadas a esta turma.`);
    }
    const { error } = await supabase.from('turmas').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  }

  // ================= AUXILIARES =================
  if (method === 'GET' && path === '/auxiliares') {
    const turmaId = params.get('turmaId') || params.get('turma_id');
    const [{ data: usuarios }, turmas, { data: mesas }, fichas] = await Promise.all([
      buscarUsuariosAtivosCache(),
      listarTurmasComContagem(),
      (turmaId
        ? supabase.from('mesas').select('id, numero, capacidade_total, tem_entrevistador, entrevistador_id, entrevistadores_ids').gte('numero', Number(turmaId) * 1000).lt('numero', Number(turmaId) * 1000 + 1000).order('numero')
        : supabase.from('mesas').select('id, numero, capacidade_total, tem_entrevistador, entrevistador_id, entrevistadores_ids').lt('numero', 1000).order('numero')),
      turmaId ? buscarTodasFichasPorTurma(turmaId) : Promise.resolve([])
    ]);

    const tIdNum = Number(turmaId || 0);
    const baseTurma = tIdNum > 0 ? tIdNum * 1000 : 0;
    const mesasDaTurma = (mesas || []).filter((m) => {
      const num = Number(m.numero || 0);
      if (tIdNum > 0) {
        return num >= baseTurma && num < baseTurma + 1000;
      }
      return num < 1000;
    });

    const ocupacaoPorMesa = new Map();
    for (const f of fichas) {
      if (f.mesa_alocada != null) {
        const mRaw = Number(f.mesa_alocada);
        const mVisual = mRaw >= 1000 ? mRaw % 1000 : mRaw;
        if (!ocupacaoPorMesa.has(mVisual)) ocupacaoPorMesa.set(mVisual, []);
        ocupacaoPorMesa.get(mVisual).push(f);
      }
    }

    const mesasEnriquecidas = mesasDaTurma
      .map((m) => {
        const numVisual = Number(m.numero) >= 1000 ? Number(m.numero) % 1000 : Number(m.numero);
        const listaOcup = ocupacaoPorMesa.get(numVisual) || [];
        const detalhes = listaOcup.map((f) => ({
          id: f.id,
          entrevista_id: f.id,
          aplicacao_id: f.id,
          cliente_id: f.id,
          nome: f.nome || f.cliente_nome || 'Participante',
          nome_cracha: f.nome_cracha || (f.nome || 'Participante').split(' ')[0],
          empresa: f.empresa || '',
          membro_giants: Boolean(f.membro_giants)
        }));
        return {
          ...m,
          numero: numVisual,
          numero_db: Number(m.numero),
          ocupantes: listaOcup,
          ocupantes_detalhes: detalhes
        };
      })
      .sort((a, b) => a.numero - b.numero);

    return {
      usuarios: usuarios || [],
      entrevistadores: (usuarios || []).filter((u) => ['entrevistador', 'admin', 'operador'].includes(String(u.papel || '').toLowerCase())),
      turmas,
      mesas: mesasEnriquecidas
    };
  }

  // ================= USUÁRIOS =================
  if (method === 'GET' && path === '/usuarios') {
    const { data, error } = await supabase
      .from('usuarios')
      .select('id, nome, email, papel, ativo')
      .order('id', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  }
  if (method === 'POST' && path === '/usuarios') {
    const { data, error } = await supabase
      .from('usuarios')
      .insert({
        nome: String(body.nome || '').trim(),
        email: String(body.email || '').trim().toLowerCase(),
        papel: String(body.papel || 'entrevistador').toLowerCase(),
        ativo: body.ativo !== false,
        pin: '1234'
      })
      .select('id, nome, email, papel, ativo')
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'PUT' && /^\/usuarios\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data, error } = await supabase
      .from('usuarios')
      .update({
        nome: body.nome,
        email: body.email ? String(body.email).trim().toLowerCase() : undefined,
        papel: body.papel ? String(body.papel).toLowerCase() : undefined,
        ativo: typeof body.ativo === 'boolean' ? body.ativo : undefined
      })
      .eq('id', id)
      .select('id, nome, email, papel, ativo')
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'PATCH' && /^\/usuarios\/\d+\/papel$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data, error } = await supabase
      .from('usuarios')
      .update({ papel: String(body.papel).toLowerCase() })
      .eq('id', id)
      .select('id, nome, email, papel, ativo')
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  // ================= CLIENTES / FICHAS =================
  if (method === 'GET' && path === '/clientes') {
    const tId = params.turmaId;
    const fichas = await buscarTodasFichasPorTurma(tId);
    return sincronizarMesasValidasDaTurma(tId, fichas);
  }
  if (method === 'POST' && path === '/clientes') {
    const { data, error } = await supabase
      .from('fichas')
      .insert({
        ...body,
        empresa: sanitizarNomeEmpresa(body.empresa),
        etapa_funil: body.etapa_funil || 'novo',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if ((method === 'PATCH' || method === 'PUT') && /^\/clientes\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const payload = { ...body, updated_at: new Date().toISOString() };
    delete payload.id;
    delete payload.dados_proposta_leve;
    delete payload.tem_comprovante;
    const { data, error } = await supabase.from('fichas').update(payload).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'PATCH' && /^\/clientes\/\d+\/almoco$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data: base, error: errB } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', id).single();
    if (errB) throw new Error(errB.message);

    const idsGrupo = Array.isArray(body.todos_empresa_ids) && body.todos_empresa_ids.length > 0
      ? body.todos_empresa_ids.map(Number)
      : await buscarMesmaEmpresaNaTurma(base);

    const tipo = String(body.tipo || '').toLowerCase();
    const agora = new Date().toISOString();
    const participantesSet = new Set(
      Array.isArray(body.participantes_ids) ? body.participantes_ids.map(Number) : idsGrupo
    );

    const atualizadas = [];
    for (const membroId of idsGrupo) {
      const selecionado = participantesSet.has(Number(membroId));
      let patchMembro;

      if (tipo) {
        const pago = tipo === 'pago' && selecionado;
        const cortesia = tipo === 'cortesia' && selecionado;
        const semAlmoco = tipo === 'sem_almoco' && selecionado;
        patchMembro = {
          almoco_pago: pago,
          cortesia_almoco: cortesia,
          atendimento_sem_almoco: semAlmoco,
          valor_almoco: pago ? 1000 : 0,
          cv_cartao: pago ? (body.cv_cartao || null) : null,
          etapa_funil: (pago || cortesia || semAlmoco) && base.etapa_funil === 'novo' ? 'almoco' : base.etapa_funil,
          updated_at: agora
        };
      } else {
        patchMembro = {
          almoco_pago: body.almoco_pago !== undefined ? Boolean(body.almoco_pago) : base.almoco_pago,
          cortesia_almoco: body.cortesia_almoco !== undefined ? Boolean(body.cortesia_almoco) : base.cortesia_almoco,
          atendimento_sem_almoco: body.atendimento_sem_almoco !== undefined ? Boolean(body.atendimento_sem_almoco) : base.atendimento_sem_almoco,
          valor_almoco: body.valor_almoco !== undefined ? Number(body.valor_almoco) : base.valor_almoco,
          cv_cartao: body.cv_cartao !== undefined ? body.cv_cartao : base.cv_cartao,
          updated_at: agora
        };
      }

      const { data: rowUpd, error: errUpd } = await supabase
        .from('fichas')
        .update(patchMembro)
        .eq('id', membroId)
        .select()
        .single();
      if (errUpd) throw new Error(errUpd.message);
      if (rowUpd) atualizadas.push(rowUpd);
    }

    const exemplo = atualizadas.find((r) => r.almoco_pago || r.cortesia_almoco || r.atendimento_sem_almoco) || atualizadas[0] || {};
    await registrarAuditoriaSb({
      turma_id: base.turma_id,
      ficha_id: id,
      empresa: base.empresa,
      cnpj: base.cnpj || base.cpf_cnpj,
      acao: 'CHECKIN_ALMOCO',
      detalhes: `Almoço atualizado (${participantesSet.size}/${idsGrupo.length} sócio(s)): tipo=${tipo || 'direto'}, pago=${Boolean(exemplo.almoco_pago)}, cortesia=${Boolean(exemplo.cortesia_almoco)}`
    });

    return { sucesso: true, fichas: atualizadas, ficha: atualizadas.find((r) => r.id === id) || atualizadas[0] };
  }

  // ================= MESAS E ENTREVISTAS =================
  if (method === 'POST' && path === '/mesas') {
    const tId = Number(body.turmaId || localStorage.getItem('turma_ativa_id') || 0);
    const baseTurma = tId > 0 ? tId * 1000 : 0;

    let proxVisual = normalizarNumeroMesaVisual(body.numero);
    if (!proxVisual) {
      let queryMesas = supabase.from('mesas').select('numero');
      if (tId > 0) {
        queryMesas = queryMesas.gte('numero', baseTurma).lt('numero', baseTurma + 1000);
      } else {
        queryMesas = queryMesas.lt('numero', 1000);
      }
      const { data: existentes } = await queryMesas;
      const usados = new Set((existentes || []).map((r) => normalizarNumeroMesaVisual(r.numero)).filter(Boolean));
      proxVisual = 1;
      while (usados.has(proxVisual)) proxVisual += 1;
    }

    const { data, error } = await supabase
      .from('mesas')
      .insert({
        numero: baseTurma + proxVisual,
        capacidade_total: Number(body.capacidade_total || 5),
        tem_entrevistador: false,
        entrevistadores_ids: []
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return { ...data, numero: proxVisual, numero_db: Number(data.numero), ocupantes: [], ocupantes_detalhes: [] };
  }
  if (method === 'PATCH' && /^\/mesas\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data, error } = await supabase
      .from('mesas')
      .update({ capacidade_total: Number(body.capacidade_total) })
      .or(`id.eq.${id},numero.eq.${id}`)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'PATCH' && /^\/mesas\/\d+\/entrevistadores$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const ids = Array.isArray(body.entrevistadores_ids) ? body.entrevistadores_ids.map(Number) : [];
    const { data, error } = await supabase
      .from('mesas')
      .update({
        entrevistadores_ids: ids,
        entrevistador_id: ids[0] || null,
        tem_entrevistador: ids.length > 0
      })
      .or(`id.eq.${id},numero.eq.${id}`)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'DELETE' && /^\/mesas\/cadeiras\/\d+$/.test(path)) {
    const fichaId = Number(path.split('/')[3]);
    const { data, error } = await supabase
      .from('fichas')
      .update({ mesa_alocada: null, assento_alocado: null, updated_at: new Date().toISOString() })
      .eq('id', fichaId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'DELETE' && /^\/mesas\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { error } = await supabase.from('mesas').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  }
  if (method === 'POST' && path === '/mesas/zerar') {
    const turmaId = Number(body.turmaId || localStorage.getItem('turma_ativa_id') || 0);
    if (!turmaId) throw new Error('Turma não informada para zerar mesas.');
    const baseTurma = turmaId * 1000;

    // 1. Remove todas as mesas da turma (e eventuais mesas globais legadas < 1000)
    await supabase.from('mesas').delete().gte('numero', baseTurma).lt('numero', baseTurma + 1000);
    await supabase.from('mesas').delete().lt('numero', 1000);

    // 2. Desvincula mesa_alocada e assento_alocado de todas as fichas dessa turma (mantendo clientes e almoço intactos)
    const { data: atualizadas, error } = await supabase
      .from('fichas')
      .update({
        mesa_alocada: null,
        assento_alocado: null,
        updated_at: new Date().toISOString()
      })
      .eq('turma_id', turmaId)
      .not('mesa_alocada', 'is', null)
      .select('id');

    if (error) throw new Error(error.message);

    await registrarAuditoriaSb({
      turma_id: turmaId,
      acao: 'ZERAR_MESAS_TURMA',
      detalhes: `Salão zerado e ${atualizadas?.length || 0} participante(s) desvinculado(s) das mesas`
    });

    return { ok: true, desvinculados: atualizadas?.length || 0 };
  }

  if (method === 'POST' && path === '/mesas/liberar-giants') {
    const turmaId = Number(body.turmaId);
    const { data, error } = await supabase
      .from('fichas')
      .update({ mesa_alocada: null, assento_alocado: null, updated_at: new Date().toISOString() })
      .eq('turma_id', turmaId)
      .eq('membro_giants', true)
      .not('mesa_alocada', 'is', null)
      .select('id');
    if (error) throw new Error(error.message);
    return { liberados: data?.length || 0 };
  }
  if (method === 'POST' && path === '/entrevistas/agendar') {
    const fichaId = Number(body.fichaId || body.aplicacaoId || body.id || (Array.isArray(body.fichaIds) ? body.fichaIds[0] : 0));
    const mesaNum = normalizarNumeroMesaVisual(body.mesaNumero ?? body.mesa_numero ?? body.mesa);
    if (!mesaNum) throw new Error('Número da mesa inválido para alocação.');

    const assento = body.assento ? Number(body.assento) : null;
    const { data: base, error: errBase } = await supabase
      .from('fichas')
      .select('id, turma_id, empresa, cnpj, cpf_cnpj, entrevistador_id')
      .eq('id', fichaId)
      .single();
    if (errBase) throw new Error(errBase.message);

    // Se o frontend enviou a lista exata de socios selecionados (ex: divisao equilibrada), respeita ela; senao aloca o grupo inteiro
    const idsAlvo = Array.isArray(body.fichaIds) && body.fichaIds.length > 0
      ? body.fichaIds.map(Number)
      : await buscarMesmaEmpresaNaTurma(base);

    const { data, error } = await supabase
      .from('fichas')
      .update({
        mesa_alocada: mesaNum,
        assento_alocado: assento,
        etapa_funil: 'em_entrevista',
        entrevistador_id: body.entrevistadorId ? Number(body.entrevistadorId) : base.entrevistador_id,
        updated_at: new Date().toISOString()
      })
      .in('id', idsAlvo)
      .select('id, mesa_alocada, assento_alocado, etapa_funil');

    if (error) throw new Error(error.message);
    return { sucesso: true, fichas: data };
  }
  if (method === 'POST' && path === '/entrevistas/resultado') {
    const fichaId = Number(body.fichaId || body.aplicacaoId || body.id);
    const { data: base } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', fichaId).single();
    const idsGrupo = await buscarMesmaEmpresaNaTurma(base);
    const resultadoNorm = String(body.resultado || '').toLowerCase();
    const jaTemPropostaOuVenda = ['aguardando_aprovacao', 'fechamento', 'concluido'].includes(
      String(base?.etapa_funil || '').toLowerCase()
    ) || Boolean(base?.dados_proposta_leve);

    if (jaTemPropostaOuVenda && !['decisao_futura', 'nao_fechou'].includes(resultadoNorm)) {
      const { data: atualizadas } = await supabase
        .from('fichas')
        .update({
          mesa_alocada: null,
          assento_alocado: null,
          ficha_fechada: true,
          updated_at: new Date().toISOString()
        })
        .in('id', idsGrupo)
        .select();
      invalidateCache('fichas');
      return { sucesso: true, fichas: atualizadas || [] };
    }

    const etapa = body.etapa_funil || (resultadoNorm === 'nao_fechou' ? 'nao_fechou' : 'decisao_futura');

    const { data, error } = await supabase
      .from('fichas')
      .update({
        etapa_funil: etapa,
        mesa_alocada: null,
        assento_alocado: null,
        ficha_fechada: true,
        fechada_em: new Date().toISOString(),
        parecer_financeiro: body.observacoes || base.parecer_financeiro,
        updated_at: new Date().toISOString()
      })
      .in('id', idsGrupo)
      .select();
    if (error) throw new Error(error.message);
    return { sucesso: true, fichas: data };
  }
  if (method === 'POST' && (path === '/entrevistas/reabrir' || /^\/entrevistas\/\d+\/reabrir$/.test(path))) {
    const segId = Number(path.split('/')[2]);
    const fichaId = Number.isFinite(segId) && segId > 0 ? segId : Number(body.fichaId || body.id || 0);
    if (!Number.isFinite(fichaId) || fichaId <= 0) {
      throw new Error('ID da ficha inválido para reabertura.');
    }

    const { data: base, error: errBase } = await supabase
      .from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO)
      .eq('id', fichaId)
      .single();
    if (errBase || !base) throw new Error('Ficha não encontrada para reabertura.');

    const idsGrupo = await buscarMesmaEmpresaNaTurma(base);

    const { data, error } = await supabase
      .from('fichas')
      .update({
        ficha_fechada: false,
        etapa_funil: 'em_entrevista',
        status_aprovacao: null,
        aprovacao_comercial_status: 'NAO_EXIGIDA',
        analise_credito_status: null,
        status_serasa_codigo: null,
        status_serasa_texto: null,
        parecer_financeiro: null,
        reaberta_em: new Date().toISOString(),
        motivo_reabertura: body.motivo || 'Reaberta para nova tratativa',
        updated_at: new Date().toISOString()
      })
      .in('id', idsGrupo)
      .select();
    if (error) throw new Error(error.message);

    // Retira propostas anteriores da fila ativa de aprovacao enquanto a ficha esta reaberta
    await supabase
      .from('propostas')
      .delete()
      .in('aplicacao_id', idsGrupo);

    await registrarAuditoriaSb({
      turmaId: base.turma_id,
      fichaId,
      empresa: base.empresa,
      cnpj: base.cnpj || base.cpf_cnpj,
      acao: 'REABERTURA_FICHA_ADMIN',
      detalhes: body.motivo || 'Ficha reaberta para nova tratativa comercial.'
    });

    invalidateCache('fichas');
    invalidateCache('turmas');
    invalidateCache('warroom');

    return { sucesso: true, fichas: data };
  }

  // ================= PRODUTOS E REGRAS =================
  if (method === 'GET' && path === '/produtos') {
    const { data, error } = await supabase.from('produtos').select('*').order('id', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  }
  if (method === 'PUT' && /^\/produtos\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const payload = { ...body };
    delete payload.id;
    const { data, error } = await supabase.from('produtos').update(payload).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (method === 'GET' && path === '/regras') {
    const { data, error } = await supabase.from('regras_comerciais').select('*').order('id', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  }
  if (method === 'PUT' && /^\/regras\/\d+$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const payload = { ...body, updated_at: new Date().toISOString() };
    delete payload.id;
    const { data, error } = await supabase.from('regras_comerciais').update(payload).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  }

  // ================= PROPOSTAS & FINANCEIRO =================
  if (method === 'GET' && (path === '/propostas' || path === '/financeiro/propostas')) {
    return listarPropostasFinanceiro(params.get('turmaId') || params.get('turma_id'));
  }
  if (method === 'GET' && /^\/financeiro\/propostas\/\d+\/comprovante$/.test(path)) {
    const id = Number(path.split('/')[3]);
    const indice = params.get('indice') !== null ? Number(params.get('indice')) : null;
    const { data, error } = await supabase.from('fichas').select('dados_proposta').eq('id', id).single();
    if (error) throw new Error(error.message);
    const dp = data?.dados_proposta || {};
    const pags = Array.isArray(dp.pagamentosEntrada) ? dp.pagamentosEntrada : [];
    const comp = (indice !== null && pags[indice]?.comprovante) || dp.comprovanteEntrada || pags.map((p) => p?.comprovante).find(Boolean);
    if (!comp) throw new Error('Nenhum comprovante anexado.');
    return comp;
  }
  if (method === 'POST' && path === '/propostas') {
    const fichaId = Number(body.aplicacaoId || body.aplicacao_id || body.fichaId);
    const { data: base, error: errB } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', fichaId).single();
    if (errB) throw new Error(errB.message);

    let aplicacaoId = Number(base.aplicacao_id || fichaId);
    const calc = calcularResumoProposta(body);
    const turmaId = Number(body.turmaId || body.turma_id || base.turma_id || 1491);

    // Garante integridade caso propostas_aplicacao_id_fkey aponte para public.aplicacoes
    const { data: appExistente } = await supabase
      .from('aplicacoes')
      .select('id')
      .eq('id', aplicacaoId)
      .maybeSingle();

    if (!appExistente) {
      const { data: appCriada, error: errApp } = await supabase
        .from('aplicacoes')
        .upsert(
          {
            id: aplicacaoId,
            turma_id: turmaId,
            nome_completo: String(base.nome || base.cliente_nome || 'Participante').slice(0, 150),
            nome_cracha: String(base.nome_cracha || (base.nome || 'Participante').split(' ')[0]).slice(0, 80),
            empresa: String(base.empresa || 'Empresa').slice(0, 150),
            cnpj: base.cnpj || base.cpf_cnpj || null,
            telefone: String(base.telefone || '00000000000').slice(0, 25)
          },
          { onConflict: 'id' }
        )
        .select('id')
        .single();
      if (errApp) throw new Error(`Falha ao sincronizar ficha em aplicacoes: ${errApp.message}`);
      if (appCriada?.id) aplicacaoId = Number(appCriada.id);
    }

    const { data: propSalva, error: errP } = await supabase
      .from('propostas')
      .insert({
        aplicacao_id: aplicacaoId,
        turma_id: turmaId,
        produto_id: body.produtoId ? Number(body.produtoId) : null,
        valor_total: calc.valorNegociado,
        valor: calc.valorNegociado,
        valor_original: calc.valorTabela || calc.valorNegociado + calc.desconto,
        valor_entrada: calc.entrada1,
        cashback: calc.cashbackEfetivo,
        desconto_aplicado: calc.desconto,
        quantidade_parcelas: calc.parcelas,
        valor_parcela: calc.valorParcela,
        metodo_pagamento: body.formaEntrada || body.forma_entrada || 'Pix',
        forma_pagamento: body.formaRestante || body.forma_restante || 'Pix',
        condicoes_especiais: body.observacoes || null,
        status: 'enviado_financeiro'
      })
      .select()
      .single();

    if (errP) throw new Error(errP.message);

    const statusAlcada = calc.exigeAlcadaComercial ? 'PENDENTE' : 'NAO_EXIGIDA';
    const dadosProposta = {
      ...body,
      propostaId: propSalva.id,
      valorTotal: calc.valorNegociado,
      valorEntrada: calc.entrada1,
      cashback: calc.cashbackEfetivo,
      desconto: calc.desconto,
      quantidadeParcelas: calc.parcelas,
      valorParcela: calc.valorParcela,
      exigeAlcadaComercial: calc.exigeAlcadaComercial,
      motivosAlcada: calc.motivosAlcada
    };

    const op = getOperadorAtual();
    const { data: fichaAtualizada, error: errF } = await supabase
      .from('fichas')
      .update({
        empresa: sanitizarNomeEmpresa(body.razaoSocial || body.empresa || base.empresa),
        cnpj: body.cnpj || base.cnpj,
        valor_negociado: calc.valorNegociado,
        desconto_concedido: calc.desconto,
        cashback: calc.cashbackEfetivo,
        etapa_funil: 'aguardando_aprovacao',
        status_aprovacao: 'pendente',
        aprovacao_comercial_status: statusAlcada,
        motivos_alcada_json: calc.motivosAlcada,
        ficha_fechada: true,
        fechada_em: new Date().toISOString(),
        fechada_por: op.id,
        mesa_alocada: null,
        assento_alocado: null,
        dados_proposta: dadosProposta,
        updated_at: new Date().toISOString()
      })
      .eq('id', aplicacaoId)
      .select()
      .single();

    if (errF) throw new Error(errF.message);

    // Sincroniza etapa_funil e status_aprovacao com os demais socios do mesmo CNPJ na turma
    const idsGrupoProp = await buscarMesmaEmpresaNaTurma(fichaAtualizada);
    const sociosRestantes = idsGrupoProp.filter((gid) => Number(gid) !== Number(aplicacaoId));
    if (sociosRestantes.length > 0) {
      await supabase
        .from('fichas')
        .update({
          etapa_funil: 'aguardando_aprovacao',
          status_aprovacao: 'pendente',
          aprovacao_comercial_status: statusAlcada,
          ficha_fechada: true,
          fechada_em: new Date().toISOString(),
          fechada_por: op.id,
          mesa_alocada: null,
          assento_alocado: null,
          updated_at: new Date().toISOString()
        })
        .in('id', sociosRestantes);
    }

    invalidateCache('fichas');
    invalidateCache('turmas');
    invalidateCache('warroom');

    await registrarAuditoriaSb({
      turmaId,
      fichaId: aplicacaoId,
      empresa: fichaAtualizada.empresa,
      cnpj: fichaAtualizada.cnpj,
      acao: 'EMISSAO_PROPOSTA',
      detalhes: `Produto: ${body.produtoNome || 'Plano'} | Negociado: R$ ${calc.valorNegociado.toFixed(2)}`
    });

    return { ...propSalva, ficha: fichaAtualizada, ficha_fechada: true, mesa_liberada: true };
  }
  if (method === 'POST' && path === '/comercial/analisar') {
    const targetId = Number(body.proposta_id || body.fichaId);
    const decNorm = String(body.decisao || '').toLowerCase();
    const aprovou = ['aprovado', 'aprovada', 'aprovar'].includes(decNorm);
    const op = getOperadorAtual();

    const { data: base } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', targetId).single();
    const idsGrupo = await buscarMesmaEmpresaNaTurma(base);

    const { data, error } = await supabase
      .from('fichas')
      .update({
        aprovacao_comercial_status: aprovou ? 'APROVADA' : 'RECUSADA',
        aprovacao_comercial_por: op.id,
        aprovacao_comercial_por_nome: op.nome,
        aprovacao_comercial_em: new Date().toISOString(),
        aprovacao_comercial_parecer: body.parecer || null,
        status_aprovacao: aprovou ? 'pendente' : 'recusada',
        etapa_funil: aprovou ? 'aguardando_aprovacao' : 'negociacao',
        ficha_fechada: aprovou,
        updated_at: new Date().toISOString()
      })
      .in('id', idsGrupo)
      .select();
    if (error) throw new Error(error.message);

    await registrarAuditoriaSb({
      turmaId: base?.turma_id,
      fichaId: targetId,
      empresa: base?.empresa,
      cnpj: base?.cnpj || base?.cpf_cnpj,
      acao: aprovou ? 'APROVACAO_ALCADA_COMERCIAL' : 'RECUSA_ALCADA_COMERCIAL',
      detalhes: body.parecer || (aprovou ? 'Alçada comercial aprovada.' : 'Alçada comercial recusada.')
    });

    invalidateCache('fichas');
    invalidateCache('warroom');

    return data.find((r) => r.id === targetId) || data[0];
  }
  if (method === 'POST' && path === '/financeiro/analisar') {
    const targetId = Number(body.proposta_id || body.fichaId);
    const decNorm = String(body.decisao || '').toLowerCase();
    const novoStatus = decNorm.includes('ressalva') ? 'aprovada_com_ressalva' : decNorm.includes('recus') || decNorm.includes('neg') ? 'recusada' : 'aprovada';
    const novaEtapa = novoStatus === 'recusada' ? 'negociacao' : 'fechamento';

    const { data: base } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', targetId).single();
    const idsGrupo = await buscarMesmaEmpresaNaTurma(base);

    const { data, error } = await supabase
      .from('fichas')
      .update({
        mesa_alocada: null,
        assento_alocado: null,
        status_aprovacao: novoStatus,
        etapa_funil: novaEtapa,
        analise_credito_status: body.analise_credito_status || (novoStatus === 'recusada' ? 'NEGADO' : 'APROVADO'),
        status_serasa_codigo: body.status_serasa_codigo || 'sem_restricao',
        status_serasa_texto: body.status_serasa_texto || null,
        parecer_financeiro: body.parecer || null,
        ficha_fechada: novoStatus !== 'recusada',
        updated_at: new Date().toISOString()
      })
      .in('id', idsGrupo)
      .select();
    if (error) throw new Error(error.message);

    // Sincroniza status da proposta na tabela propostas para o grupo aprovado/recusado
    await supabase
      .from('propostas')
      .update({
        status: novoStatus,
        fechado_em: novoStatus !== 'recusada' ? new Date().toISOString() : null
      })
      .in('aplicacao_id', idsGrupo);

    await registrarAuditoriaSb({
      turmaId: base?.turma_id,
      fichaId: targetId,
      empresa: base?.empresa,
      cnpj: base?.cnpj || base?.cpf_cnpj,
      acao:
        novoStatus === 'aprovada'
          ? 'APROVACAO_FINANCEIRA'
          : novoStatus === 'aprovada_com_ressalva'
          ? 'APROVACAO_RESSALVA_FINANCEIRA'
          : 'RECUSA_FINANCEIRA',
      detalhes: body.parecer || `Deliberação financeira: ${novoStatus}`
    });

    invalidateCache('fichas');
    invalidateCache('turmas');
    invalidateCache('warroom');

    return data.find((r) => r.id === targetId) || data[0];
  }
  if (method === 'POST' && path === '/financeiro/devolver') {
    const targetId = Number(body.fichaId || body.proposta_id);
    const { data: base } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', targetId).single();
    const idsGrupo = await buscarMesmaEmpresaNaTurma(base);

    const { data, error } = await supabase
      .from('fichas')
      .update({
        status_aprovacao: 'ajuste_solicitado',
        etapa_funil: 'em_entrevista',
        ficha_fechada: false,
        parecer_financeiro: body.motivo,
        updated_at: new Date().toISOString()
      })
      .in('id', idsGrupo)
      .select();
    if (error) throw new Error(error.message);
    return { sucesso: true, ficha: data.find((r) => r.id === targetId) || data[0] };
  }
  if (method === 'PATCH' && /^\/propostas\/\d+\/vender$/.test(path)) {
    const id = Number(path.split('/')[2]);
    const { data: base } = await supabase.from('vw_fichas_operacao').select(COLS_VW_FICHAS_OPERACAO).eq('id', id).single();
    const idsGrupo = await buscarMesmaEmpresaNaTurma(base);
    const { data, error } = await supabase
      .from('fichas')
      .update({ etapa_funil: 'concluido', status_aprovacao: 'aprovada', ficha_fechada: true, updated_at: new Date().toISOString() })
      .in('id', idsGrupo)
      .select();
    if (error) throw new Error(error.message);
    return data.find((r) => r.id === id) || data[0];
  }

  // ================= WAR ROOM, NOTIFICAÇÕES & AUDITORIA =================
  if (method === 'GET' && path === '/war-room/resumo') {
    return montarResumoWarRoom(params.get('turmaId') || params.get('turma_id'));
  }
  if (method === 'POST' && path === '/entrevistas/auto-distribuir') {
    const turmaId = resolverTurmaAtivaFallback(body?.turmaId);
    const alocacoes = Array.isArray(body?.alocacoes) ? body.alocacoes : [];
    if (!turmaId || alocacoes.length === 0) {
      throw new Error('Nenhuma alocação válida informada para distribuição automática.');
    }

    let totalAlocados = 0;
    for (const item of alocacoes) {
      const ids = (item.fichaIds || []).map(Number).filter(Boolean);
      const mesaNum = Number(item.mesaNumero || 0);
      if (ids.length === 0 || mesaNum <= 0) continue;

      const { error } = await supabase
        .from('fichas')
        .update({
          mesa_alocada: mesaNum,
          etapa_funil: 'em_entrevista',
          updated_at: new Date().toISOString()
        })
        .in('id', ids)
        .eq('turma_id', turmaId);

      if (error) throw new Error(error.message);
      totalAlocados += ids.length;
    }

    await registrarAuditoriaSb({
      turmaId,
      acao: 'ALOCACAO_MESA',
      detalhes: `Distribuição automática no salão: ${totalAlocados} participante(s) alocado(s) em ${alocacoes.length} empresa(s).`
    });

    invalidateCache('fichas');
    invalidateCache('turmas');
    invalidateCache('warroom');
    return { ok: true, totalAlocados };
  }

  if (method === 'GET' && path === '/notificacoes') {
    const turmaId = params.get('turmaId') || params.get('turma_id');
    let qEv = supabase
      .from('auditoria_eventos')
      .select('id, turma_id, ficha_id, empresa, cnpj, acao, detalhes, usuario_nome, usuario_papel, created_at')
      .order('id', { ascending: false })
      .limit(35);
    if (turmaId) qEv = qEv.eq('turma_id', Number(turmaId));

    const qPend = turmaId
      ? supabase
          .from('fichas')
          .select('id, status_aprovacao, aprovacao_comercial_status, etapa_funil')
          .eq('turma_id', Number(turmaId))
          .eq('status_aprovacao', 'pendente')
      : Promise.resolve({ data: [] });

    const [{ data: eventos }, { data: pendRows }] = await Promise.all([qEv, qPend]);
    let pendentesComercial = 0;
    let pendentesFinanceiro = 0;
    for (const f of pendRows || []) {
      const com = f.aprovacao_comercial_status || 'NAO_EXIGIDA';
      if (com === 'PENDENTE' && !['decisao_futura', 'nao_fechou', 'reprovado'].includes(f.etapa_funil)) {
        pendentesComercial += 1;
      } else if (com !== 'PENDENTE' && f.etapa_funil === 'aguardando_aprovacao') {
        pendentesFinanceiro += 1;
      }
    }

    return {
      eventos: eventos || [],
      resumo: { pendentes_comercial: pendentesComercial, pendentes_financeiro: pendentesFinanceiro }
    };
  }
  if (method === 'GET' && path === '/auditoria') {
    const turmaId = params.get('turmaId') || params.get('turma_id');
    let q = supabase
      .from('auditoria_eventos')
      .select('id, turma_id, ficha_id, empresa, cnpj, acao, detalhes, usuario_nome, usuario_papel, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (turmaId) q = q.or(`turma_id.eq.${Number(turmaId)},turma_id.is.null`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data || [];
  }

  // ================= ADMIN DUPLICIDADES =================
  if (method === 'POST' && path === '/admin/corrigir-duplicidade') {
    const principalId = Number(body.principalId || body.fichaPrincipalId);
    const duplicadosIds = (body.duplicadosIds || []).map(Number).filter((x) => x && x !== principalId);
    if (principalId && duplicadosIds.length > 0) {
      await supabase.from('propostas').update({ aplicacao_id: principalId }).in('aplicacao_id', duplicadosIds);
      await supabase.from('fichas').delete().in('id', duplicadosIds);
    }
    return { sucesso: true, removidos: duplicadosIds.length };
  }

  throw new Error(`Rota não mapeada no cliente Supabase: ${method} ${path}`);
}

export async function request(endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const body = options.body ? (typeof options.body === 'string' ? JSON.parse(options.body) : options.body) : {};

  if (method !== 'GET') {
    if (typeof window !== 'undefined') {
      window.__gfLastLocalMutationTs = Date.now();
    }
    invalidateCache('fichas'); invalidateCache('turmas'); invalidateCache('propostas'); invalidateCache('mesas');
    invalidarCacheApi();
  }

  const cacheKey = `${method}:${endpoint}`;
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

  const exec = async () => {
    const dados = await rotearSupabase(method, endpoint, body);
    if (method === 'GET' && !options.noCache) {
      responseCache.set(cacheKey, { data: dados, timestamp: Date.now() });
    }
    return dados;
  };

  if (method === 'GET' && !options.noCache) {
    const p = exec().finally(() => inFlightGets.delete(cacheKey));
    inFlightGets.set(cacheKey, p);
    return p;
  }

  return exec();
}

export const api = {
  get: (url, opts = {}) => request(url, { method: 'GET', ...opts }),
  post: (url, body) => request(url, { method: 'POST', body }),
  put: (url, body) => request(url, { method: 'PUT', body }),
  patch: (url, body = {}) => request(url, { method: 'PATCH', body }),
  delete: (url) => request(url, { method: 'DELETE' }),
  invalidarCache: invalidarCacheApi
};

export default api;


