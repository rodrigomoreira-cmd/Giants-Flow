import { gerarChaveEmpresa, isMembroGiants, participaAlmoco } from './empresa-engine';

export function consolidarWarRoom({
  turmaId = 1491,
  turma = null,
  fichas = [],
  propostas = [],
  produtos = [],
  auditoria = []
}) {
  const tId = Number(turmaId || 1491);
  const nomeTurmaEvento = turma?.nome || 'Casais Empreendedores';
  let dataTurmaFormatada = new Date().toLocaleDateString('pt-BR').replace(/\//g, '.');
  if (turma?.data_inicio) {
    const dt = new Date(turma.data_inicio);
    if (!isNaN(dt.getTime())) {
      dataTurmaFormatada = dt.toLocaleDateString('pt-BR').replace(/\//g, '.');
    }
  }

  const propPorFicha = new Map();
  for (const p of propostas || []) {
    if (p.aplicacao_id && !propPorFicha.has(p.aplicacao_id)) {
      propPorFicha.set(p.aplicacao_id, p);
    }
  }
  const prodPorId = new Map((produtos || []).map((pr) => [pr.id, pr]));

  const todasEmpresasSet = new Set();
  const gruposNaoGiantsMap = new Map();
  const giantsRows = [];
  const giantsEmpresasSet = new Set();

  let totalAlmocoArrecadado = 0;
  let qtdAlmocoPago = 0;
  let qtdCortesias = 0;

  for (const r of fichas || []) {
    totalAlmocoArrecadado += Number(r.valor_almoco || 0);
    if (r.almoco_pago || Number(r.valor_almoco || 0) > 0) qtdAlmocoPago += 1;
    if (r.cortesia_almoco) qtdCortesias += 1;

    const chave = gerarChaveEmpresa(r);
    todasEmpresasSet.add(chave);

    if (isMembroGiants(r)) {
      giantsRows.push(r);
      giantsEmpresasSet.add(chave);
    } else {
      if (!gruposNaoGiantsMap.has(chave)) gruposNaoGiantsMap.set(chave, []);
      gruposNaoGiantsMap.get(chave).push(r);
    }
  }

  const linhasProduto = {
    GIANTS: { linha: 'GIANTS', contratos: 0, empresas: 0, pessoas: 0, empresasComSocio: 0, bruto: 0, descontos: 0, cashback: 0, permuta: 0, liquido: 0, entradas: 0 },
    PAC: { linha: 'PAC', contratos: 0, empresas: 0, pessoas: 0, empresasComSocio: 0, bruto: 0, descontos: 0, cashback: 0, permuta: 0, liquido: 0, entradas: 0 },
    AE: { linha: 'AE', contratos: 0, empresas: 0, pessoas: 0, empresasComSocio: 0, bruto: 0, descontos: 0, cashback: 0, permuta: 0, liquido: 0, entradas: 0 }
  };

  const formasEntradaMap = new Map();
  const statusFinanceiro = { aprovadas: 0, pendentes: 0, recusadas: 0 };
  const funil = {
    totalEmpresasNaoGiants: gruposNaoGiantsMap.size,
    fichasPreenchidas: 0,
    emMesaAgora: 0,
    encerradasTotal: 0,
    fechamentos: 0,
    naoFechouOuFuturo: 0
  };
  const ultimosFechamentos = [];

  for (const membros of gruposNaoGiantsMap.values()) {
    if (membros.some((m) => participaAlmoco(m))) funil.fichasPreenchidas += 1;
    if (membros.some((m) => m.mesa_alocada !== null && m.mesa_alocada !== undefined)) funil.emMesaAgora += 1;

    const principal =
      membros.find((m) => (m.dados_proposta_leve || m.dados_proposta) || propPorFicha.has(m.id)) ||
      membros.find((m) => m.ficha_fechada) ||
      membros[0];

    const encerrada = membros.some(
      (m) =>
        Boolean(m.ficha_fechada) ||
        ['aguardando_aprovacao', 'fechamento', 'concluido', 'reprovado'].includes(String(m.etapa_funil || '').toLowerCase())
    );
    if (encerrada) funil.encerradasTotal += 1;

    const p = propPorFicha.get(principal.id);
    const prod = prodPorId.get(p?.produto_id);
    const dpRaw = principal.dados_proposta_leve || principal.dados_proposta;
    const dp = dpRaw && typeof dpRaw === 'object' ? dpRaw : null;
    const gerouVenda = Boolean(dp || p || Number(principal.valor_negociado || 0) > 0);

    if (gerouVenda) {
      funil.fechamentos += 1;
      const catRaw = String(dp?.categoriaProduto || prod?.categoria || dp?.produtoNome || prod?.nome || 'GIANTS').toUpperCase();
      const cat = catRaw.includes('PAC') ? 'PAC' : catRaw.includes('AE') || catRaw.includes('ACELERADOR') ? 'AE' : 'GIANTS';

      let qtdPessoasContrato = 1;
      if (Array.isArray(dp?.sociosDetalhes) && dp.sociosDetalhes.length > 0) {
        qtdPessoasContrato = Math.max(1, dp.sociosDetalhes.filter((s) => s.entraNoContrato !== false).length);
      } else {
        qtdPessoasContrato = Math.max(1, Number(dp?.socios || 1));
      }

      const valorNegociado = Number(p?.valor_total || dp?.valorTotal || principal.valor_negociado || 0);
      const desconto = Number(dp?.desconto ?? p?.desconto_aplicado ?? principal.desconto_concedido ?? 0);
      const valorTabela = Number(dp?.valorTabela || valorNegociado + desconto);
      const cashback = cat === 'PAC' ? 0 : Number(dp?.cashback ?? p?.cashback ?? principal.cashback ?? 0);
      const permuta = Number(dp?.permuta || 0);
      const valorLiquido = Math.max(0, valorNegociado - cashback - permuta);
      const entrada1 = Number(dp?.valorEntrada ?? p?.valor_entrada ?? 0);
      const entrada2 = Number(dp?.entradaComplementar || 0);
      const formaEnt = String(dp?.formaEntrada || p?.metodo_pagamento || 'Pix').trim();

      linhasProduto[cat].contratos += 1;
      linhasProduto[cat].empresas += 1;
      linhasProduto[cat].pessoas += qtdPessoasContrato;
      if (qtdPessoasContrato > 1) linhasProduto[cat].empresasComSocio += 1;
      linhasProduto[cat].bruto += valorTabela;
      linhasProduto[cat].descontos += desconto;
      linhasProduto[cat].cashback += cashback;
      linhasProduto[cat].permuta += permuta;
      linhasProduto[cat].liquido += valorLiquido;
      linhasProduto[cat].entradas += entrada1;

      formasEntradaMap.set(formaEnt, (formasEntradaMap.get(formaEnt) || 0) + entrada1);

      const stAprov = String(principal.status_aprovacao || 'pendente').toLowerCase();
      if (['aprovada', 'aprovado', 'aprovada_com_ressalva'].includes(stAprov)) statusFinanceiro.aprovadas += 1;
      else if (['recusada', 'recusado', 'negado'].includes(stAprov)) statusFinanceiro.recusadas += 1;
      else statusFinanceiro.pendentes += 1;

      ultimosFechamentos.push({
        id: principal.id,
        empresa: principal.empresa,
        cnpj: principal.cnpj || principal.cpf_cnpj || '',
        titular: principal.nome_participante,
        linha: cat,
        produto: dp?.produtoNome || prod?.nome || cat,
        pessoasNoContrato: qtdPessoasContrato,
        valorLiquido,
        entrada1,
        entrada2,
        formaEntrada: formaEnt,
        parcelas: Number(dp?.quantidadeParcelas || p?.quantidade_parcelas || 1),
        statusAprovacao: stAprov,
        updatedAt: principal.updated_at
      });
    } else if (encerrada) {
      funil.naoFechouOuFuturo += 1;
    }
  }

  ultimosFechamentos.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

  const totais = Object.values(linhasProduto).reduce(
    (acc, item) => ({
      contratos: acc.contratos + item.contratos,
      pessoas: acc.pessoas + item.pessoas,
      empresasComSocio: acc.empresasComSocio + item.empresasComSocio,
      bruto: acc.bruto + item.bruto,
      descontos: acc.descontos + item.descontos,
      cashback: acc.cashback + item.cashback,
      permuta: acc.permuta + item.permuta,
      liquido: acc.liquido + item.liquido,
      entradas: acc.entradas + item.entradas
    }),
    { contratos: 0, pessoas: 0, empresasComSocio: 0, bruto: 0, descontos: 0, cashback: 0, permuta: 0, liquido: 0, entradas: 0 }
  );

  const caixaTotal = totais.entradas + totalAlmocoArrecadado;
  const competenciaTotal = totais.liquido;
  const baseConversao = funil.fichasPreenchidas > 0 ? funil.fichasPreenchidas : funil.totalEmpresasNaoGiants;
  const taxaConversao = baseConversao > 0 ? Number(((funil.fechamentos / baseConversao) * 100).toFixed(2)) : 0;

  return {
    turmaId: tId,
    atualizadoEm: new Date().toISOString(),
    baseTurma: {
      totalAlunos: (fichas || []).length,
      totalEmpresasCnpj: todasEmpresasSet.size,
      fichasPreenchidas: funil.fichasPreenchidas,
      empresasElegiveisSemGiants: funil.totalEmpresasNaoGiants
    },
    giants: {
      membrosPresentesTurma: giantsRows.length,
      empresasPresentesTurma: giantsEmpresasSet.size,
      totalEmpresasCompraram: linhasProduto.GIANTS.empresas,
      totalPessoasFecharam: linhasProduto.GIANTS.pessoas,
      empresasComSocio: linhasProduto.GIANTS.empresasComSocio,
      competencia: linhasProduto.GIANTS.liquido,
      caixaEntradas: linhasProduto.GIANTS.entradas
    },
    pac: {
      totalEmpresasCompraram: linhasProduto.PAC.empresas,
      totalPessoasFecharam: linhasProduto.PAC.pessoas,
      empresasComSocio: linhasProduto.PAC.empresasComSocio,
      competencia: linhasProduto.PAC.liquido,
      caixaEntradas: linhasProduto.PAC.entradas
    },
    kpis: {
      faturamentoBruto: totais.bruto,
      faturamentoLiquido: competenciaTotal,
      competencia: competenciaTotal,
      caixa: caixaTotal,
      caixaImediatoEvento: caixaTotal,
      totalDescontos: totais.descontos,
      totalCashback: totais.cashback,
      totalPermuta: totais.permuta,
      entradasImediatas: totais.entradas,
      almocoArrecadado: totalAlmocoArrecadado,
      qtdAlmocoPago,
      qtdCortesias,
      contratosFechados: totais.contratos,
      pessoasFechadasTotal: totais.pessoas,
      taxaConversao
    },
    panoramaExecutivo: {
      tituloEvento: nomeTurmaEvento,
      dataEvento: dataTurmaFormatada,
      totalAlunos: (fichas || []).length,
      totalEmpresasCnpj: todasEmpresasSet.size,
      fichasPreenchidas: funil.fichasPreenchidas,
      giantsMembrosPresentes: giantsRows.length,
      giantsEmpresasPresentes: giantsEmpresasSet.size,
      giantsEmpresas: linhasProduto.GIANTS.empresas,
      giantsPessoas: linhasProduto.GIANTS.pessoas,
      giantsEmpresasComSocio: linhasProduto.GIANTS.empresasComSocio,
      giantsCompetencia: linhasProduto.GIANTS.liquido,
      pacEmpresas: linhasProduto.PAC.empresas,
      pacPessoas: linhasProduto.PAC.pessoas,
      pacEmpresasComSocio: linhasProduto.PAC.empresasComSocio,
      pacCompetencia: linhasProduto.PAC.liquido,
      caixa: caixaTotal,
      competencia: competenciaTotal,
      txConversaoFichas: taxaConversao
    },
    porLinha: Object.values(linhasProduto),
    formasEntrada: Array.from(formasEntradaMap.entries()).map(([forma, valor]) => ({ forma, valor })),
    statusFinanceiro,
    funil,
    ultimosFechamentos: ultimosFechamentos.slice(0, 15),
    auditoria: auditoria || []
  };
}
