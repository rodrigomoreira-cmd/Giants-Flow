import { api } from '../services/api';
import { supabase } from '../lib/supabase';

const extrairCnpjFormatado = (r) => {
  const cnpjCol = String(r?.cnpj || '').replace(/\D/g, '');
  if (cnpjCol.length === 14) {
    return cnpjCol.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  const docCol = String(r?.cpf_cnpj || '').replace(/\D/g, '');
  if (docCol.length === 14) {
    return docCol.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  return String(r?.cnpj || r?.cpf_cnpj || '').trim();
};

const chaveEmpresa = (r) => {
  const cnpjDigits = extrairCnpjFormatado(r).replace(/\D/g, '');
  if (cnpjDigits.length === 14) return `cnpj:${cnpjDigits}`;

  const empNorm = String(r?.empresa || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (empNorm && !['empresa sga', 'sem empresa', 'empresa nao informada'].includes(empNorm)) {
    return `emp:${empNorm}`;
  }
  return `id:${r?.id}`;
};

const extrairTimestamp = (r) => {
  const raw = r?.updated_at || r?.created_at || '';
  const ts = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ts) ? ts : 0;
};

const montarMapaResponsaveis = (fichas = []) => {
  const grupos = new Map();
  for (const f of fichas) {
    const ch = chaveEmpresa(f);
    if (!grupos.has(ch)) grupos.set(ch, []);
    grupos.get(ch).push(f);
  }

  const mapa = new Map();
  for (const [ch, membros] of grupos.entries()) {
    const ordenados = [...membros].sort((a, b) => {
      const diff = extrairTimestamp(b) - extrairTimestamp(a);
      if (diff !== 0) return diff;
      return Number(b?.id || 0) - Number(a?.id || 0);
    });

    const fichaCloser = ordenados.find((m) => String(m?.vendedor_nome || '').trim());
    const fichaSdr = ordenados.find((m) => String(m?.sdr_nome || '').trim());

    const vendedorNome = String(fichaCloser?.vendedor_nome || '').trim();
    const vendedorDepartamento = fichaCloser
      ? String(fichaCloser?.vendedor_departamento || '').trim()
      : '';
    const sdrNome = String(fichaSdr?.sdr_nome || '').trim();

    mapa.set(ch, {
      isLeadBase: Boolean(vendedorNome),
      vendedorNome,
      vendedorDepartamento,
      sdrNome
    });
  }

  return mapa;
};

const formatarDataHoraBR = (raw) => {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw);
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const arred2 = (v) => Number(Number(v || 0).toFixed(2));

export async function exportarConsolidadoFinanceiro({
  turmaId,
  formato = 'xlsx',
  nomeArquivoBase = 'fechamento-financeiro'
} = {}) {
  const rawTurma = turmaId || localStorage.getItem('turma_ativa_id') || '1491';
  const digits = String(rawTurma).replace(/\D/g, '');
  const tId = digits ? Number(digits) : 1491;

  const [clientesRes, propsRes, prodsRes] = await Promise.all([
    api.get(`/clientes?turmaId=${tId}`),
    supabase
      .from('propostas')
      .select('id, aplicacao_id, produto_id, valor_total, valor_entrada, cashback, metodo_pagamento, forma_pagamento, quantidade_parcelas, valor_parcela, status, created_at, fechado_em, condicoes_especiais, desconto_aplicado, valor_original, valor, turma_id')
      .eq('turma_id', tId)
      .order('id', { ascending: false }),
    supabase.from('produtos').select('id, nome, categoria')
  ]);

  if (propsRes.error) throw new Error(propsRes.error.message);
  if (prodsRes.error) throw new Error(prodsRes.error.message);

  const todasFichas = Array.isArray(clientesRes) ? clientesRes : clientesRes?.clientes || [];
  const fichasNaoGiants = todasFichas
    .filter((f) => !Boolean(f?.membro_giants))
    .sort((a, b) => {
      const cmpEmp = String(a?.empresa || '').localeCompare(String(b?.empresa || ''), 'pt-BR', { sensitivity: 'base' });
      if (cmpEmp !== 0) return cmpEmp;
      return Number(a?.id || 0) - Number(b?.id || 0);
    });

  if (fichasNaoGiants.length === 0) {
    return { totalRegistros: 0 };
  }

  const propPorFicha = new Map();
  for (const p of propsRes.data || []) {
    const fId = Number(p?.aplicacao_id || 0);
    if (fId && !propPorFicha.has(fId)) {
      propPorFicha.set(fId, p);
    }
  }
  const prodPorId = new Map((prodsRes.data || []).map((pr) => [Number(pr.id), pr]));
  const respPorEmpresa = montarMapaResponsaveis(todasFichas);

  const linhas = fichasNaoGiants.map((r) => {
    const p = propPorFicha.get(Number(r.id)) || null;
    const rawDp = r.dados_proposta_leve || r.dados_proposta || null;
    let dp = {};
    if (rawDp && typeof rawDp === 'object') {
      dp = rawDp;
    } else if (typeof rawDp === 'string') {
      try {
        dp = JSON.parse(rawDp) || {};
      } catch (_) {
        dp = {};
      }
    }

    const resp = respPorEmpresa.get(chaveEmpresa(r)) || {
      isLeadBase: Boolean(String(r?.vendedor_nome || '').trim()),
      vendedorNome: String(r?.vendedor_nome || '').trim(),
      vendedorDepartamento: String(r?.vendedor_departamento || '').trim(),
      sdrNome: String(r?.sdr_nome || '').trim()
    };

    const prodObj = prodPorId.get(Number(p?.produto_id || dp?.produtoId));
    const produtoNome = String(dp?.produtoNome || prodObj?.nome || '').trim();

    const valorNeg = Number(p?.valor_total || dp?.valorTotal || r?.valor_negociado || 0);
    const desc = Number(dp?.desconto ?? p?.desconto_aplicado ?? r?.desconto_concedido ?? 0);
    const valTab = Number(dp?.valorTabela || p?.valor_original || (valorNeg > 0 ? valorNeg + desc : 0));
    const cb = Number(dp?.cashback ?? p?.cashback ?? r?.cashback ?? 0);
    const perm = Number(dp?.permuta || 0);
    const valLiq = Math.max(0, valorNeg - cb - perm);

    const pagsEntrada = Array.isArray(dp?.pagamentosEntrada) ? dp.pagamentosEntrada : [];
    const ent1 = Number(dp?.valorEntrada ?? p?.valor_entrada ?? 0);
    const formaEnt1 =
      dp?.formaEntrada ||
      dp?.formaPagamentoEntrada ||
      dp?.metodoEntrada ||
      pagsEntrada.map((x) => x?.forma || x?.metodo).filter(Boolean).join(' + ') ||
      p?.forma_pagamento ||
      '';
    const ent2 = Number(dp?.entradaComplementar || 0);
    const dataEnt2 = dp?.dataEntradaComplementar || dp?.dataEntrada2 || '';

    const identPags = pagsEntrada
      .map((x) => x?.cv || x?.identificador || x?.codigo || x?.link)
      .filter(Boolean)
      .join(' | ');
    const identificador =
      dp?.identificadorPagamento ||
      dp?.cvCartao ||
      dp?.cv_cartao ||
      dp?.linkPagamento ||
      identPags ||
      r?.cv_cartao ||
      '';

    const parcelasRest = dp?.parcelasRestante ?? dp?.quantidadeParcelas ?? dp?.parcelas ?? p?.quantidade_parcelas ?? '';
    const valorParcela = Number(dp?.valorParcela ?? p?.valor_parcela ?? 0);
    const formaRest =
      dp?.formaRestante ||
      dp?.formaPagamentoRestante ||
      dp?.metodoRestante ||
      p?.metodo_pagamento ||
      '';

    const sociosNomes = Array.isArray(dp?.sociosDetalhes)
      ? dp.sociosDetalhes.filter((s) => s?.entraNoContrato).map((s) => s?.nome).filter(Boolean).join(' | ')
      : '';

    const serasaLabel = [r?.status_serasa_codigo, r?.status_serasa_texto].filter(Boolean).join(' - ');

    return {
      'ID Ficha': r.id,
      Turma: r.turma_id || tId,
      Empresa: r.empresa || '',
      CNPJ: extrairCnpjFormatado(r),
      Classificacao: resp.isLeadBase ? 'Lead Base' : 'Lead Novo',
      'Especialista (Closer)': resp.vendedorNome,
      SDR: resp.sdrNome,
      'Setor / Departamento': resp.vendedorDepartamento,
      Participante: r.nome_participante || '',
      Telefone: r.telefone || '',
      Email: r.email || '',
      'Almoco Pago (R$)': arred2(r.valor_almoco),
      'Cortesia Almoco': r.cortesia_almoco ? 'Sim' : 'Nao',
      'Etapa Funil': r.etapa_funil || '',
      'Status Aprovacao': r.status_aprovacao || '',
      Credito: r.analise_credito_status || '',
      'Status Serasa': serasaLabel,
      'Produto / Plano': produtoNome,
      'Valor Tabela (R$)': arred2(valTab),
      'Desconto (R$)': arred2(desc),
      'Cashback Abatido (R$)': arred2(cb),
      'Permuta (R$)': arred2(perm),
      'Valor Liquido (R$)': arred2(valLiq),
      'Entrada 1 (R$)': arred2(ent1),
      'Forma Entrada 1': formaEnt1,
      'Entrada 2 (R$)': arred2(ent2),
      'Data Entrada 2': dataEnt2,
      'Identificador (CV/Link)': identificador,
      'Parcelas Restante': parcelasRest === '' ? '' : Number(parcelasRest),
      'Valor Parcela (R$)': arred2(valorParcela),
      'Forma Restante': formaRest,
      'Socios no Contrato': sociosNomes,
      'Parecer Financeiro': String(r.parecer_financeiro || '').replace(/\r?\n/g, ' ').trim(),
      'Atualizado Em': formatarDataHoraBR(r.updated_at)
    };
  });

  if (formato === 'csv') {
    const colunas = Object.keys(linhas[0]);
    const escapar = (val) => {
      if (typeof val === 'number') {
        return Number.isInteger(val) && !String(val).includes('.')
          ? String(val)
          : val.toFixed(2).replace('.', ',');
      }
      const str = String(val ?? '').replace(/\r?\n|\r/g, ' ').trim();
      return `"${str.replace(/"/g, '""')}"`;
    };

    const colunasMoeda = new Set([
      'Almoco Pago (R$)',
      'Valor Tabela (R$)',
      'Desconto (R$)',
      'Cashback Abatido (R$)',
      'Permuta (R$)',
      'Valor Liquido (R$)',
      'Entrada 1 (R$)',
      'Entrada 2 (R$)',
      'Valor Parcela (R$)'
    ]);

    const csv = '\uFEFF' + [
      colunas.join(';'),
      ...linhas.map((row) =>
        colunas
          .map((c) => {
            if (colunasMoeda.has(c)) {
              return Number(row[c] || 0).toFixed(2).replace('.', ',');
            }
            return escapar(row[c]);
          })
          .join(';')
      )
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${nomeArquivoBase}-turma-${tId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { totalRegistros: linhas.length };
  }

  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(linhas);
  ws['!cols'] = [
    { wch: 10 }, { wch: 10 }, { wch: 36 }, { wch: 20 },
    { wch: 13 }, { wch: 28 }, { wch: 26 }, { wch: 22 },
    { wch: 28 }, { wch: 16 }, { wch: 28 }, { wch: 16 },
    { wch: 15 }, { wch: 18 }, { wch: 18 }, { wch: 14 },
    { wch: 24 }, { wch: 28 }, { wch: 17 }, { wch: 15 },
    { wch: 20 }, { wch: 15 }, { wch: 17 }, { wch: 15 },
    { wch: 18 }, { wch: 15 }, { wch: 15 }, { wch: 22 },
    { wch: 16 }, { wch: 17 }, { wch: 18 }, { wch: 32 },
    { wch: 36 }, { wch: 18 }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Consolidado');
  XLSX.writeFile(wb, `${nomeArquivoBase}-turma-${tId}.xlsx`);
  return { totalRegistros: linhas.length };
}