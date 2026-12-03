// Fonte Única da Verdade — Identidade Canônica de Empresas/CNPJ e Ranking por Momento da Aplicação
export const MOMENTOS_APLICACAO_META = [
  { chave: 'Coffee', titulo: 'Coffee', icone: '☕', cor: '#b45309', bg: '#fef3c7', barra: '#f59e0b' },
  { chave: 'Almoço', titulo: 'Almoço', icone: '🍽️', cor: '#c2410c', bg: '#ffedd5', barra: '#ff5722' },
  { chave: 'Janta', titulo: 'Janta', icone: '🌙', cor: '#4338ca', bg: '#e0e7ff', barra: '#6366f1' },
  { chave: 'Outro Momento', titulo: 'Outro Momento', icone: '✨', cor: '#0f766e', bg: '#ccfbf1', barra: '#14b8a6' }
];

export function isCadastradoGiants(c) {
  return Boolean(c?.membro_giants) || String(c?.origem || '').toUpperCase().includes('GIAN');
}

export function extrairCnpjLimpo(c) {
  const cnpj = String(c?.cnpj || '').replace(/\D/g, '');
  if (cnpj.length === 14) return cnpj;
  const doc = String(c?.cpf_cnpj || '').replace(/\D/g, '');
  return doc.length === 14 ? doc : '';
}

export function normalizarNomeEmpresa(nome) {
  return String(nome || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function normalizarChaveEmpresa(c) {
  const cnpj = extrairCnpjLimpo(c);
  if (cnpj) return `cnpj:${cnpj}`;
  const emp = normalizarNomeEmpresa(c?.empresa);
  if (emp && emp !== 'empresasga' && emp !== 'empresanaoinformada') return `emp:${emp}`;
  return `id:${c?.id}`;
}

export function classificarMomentoAplicacao(valorBruto) {
  const raw = String(valorBruto || '').trim();
  if (!raw) return '';
  if (raw === 'Coffee') return 'Coffee';
  if (raw === 'Almoço' || raw === 'Almoco') return 'Almoço';
  if (raw === 'Janta' || raw === 'Jantar') return 'Janta';
  return 'Outro Momento';
}

export function calcularRankingMomentos(empresasElegiveis = []) {
  const contagem = {
    Coffee: 0,
    'Almoço': 0,
    Janta: 0,
    'Outro Momento': 0
  };
  let semMomentoQtd = 0;

  for (const g of empresasElegiveis) {
    const membros = Array.isArray(g?.membros) ? g.membros : [g];
    const membroComMomento = membros.find((m) => String(m?.momento_aplicacao || '').trim() !== '');
    const categoria = classificarMomentoAplicacao(membroComMomento?.momento_aplicacao);
    if (!categoria) {
      semMomentoQtd += 1;
    } else {
      contagem[categoria] = (contagem[categoria] || 0) + 1;
    }
  }

  const totalClassificadas = Object.values(contagem).reduce((acc, v) => acc + v, 0);
  const maiorQtd = Math.max(...Object.values(contagem), 0);

  const ranking = MOMENTOS_APLICACAO_META.map((cat) => {
    const qtd = contagem[cat.chave] || 0;
    const pct = totalClassificadas > 0 ? Math.round((qtd / totalClassificadas) * 100) : 0;
    return {
      ...cat,
      qtd,
      pct,
      lider: maiorQtd > 0 && qtd === maiorQtd
    };
  }).sort((a, b) => b.qtd - a.qtd);

  return {
    ranking,
    totalClassificadas,
    semMomentoQtd
  };
}
