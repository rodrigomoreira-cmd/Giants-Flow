// Fonte Única da Verdade — Regras Comerciais, Preços, Cashback e Alçadas
export const PRECOS_BASE_FALLBACK = {
  'GIANTS - Titular (Empresa)': 279000,
  'PAC - Completo': 69900,
  'PAC - Compacto': 59900,
  'AE - Condição Especial (Evento)': 29990,
  'AE - Tabela Regular': 45990
};

export const ADICIONAL_SOCIO_FALLBACK = {
  GIANTS: 90000,
  AE: 9900,
  PAC: 0
};

export const PRODUTOS_FECHAMENTO = [
  'Fechou GIANTS',
  'Fechou PAC',
  'Downsell PAC',
  'Fechou AE'
];

export function ehResultadoFechamento(resultado) {
  return PRODUTOS_FECHAMENTO.includes(String(resultado || '').trim());
}

/**
 * Calcula valores, abatimentos, parcelas e gatilhos de aprovação comercial/financeira.
 * Função pura compartilhada entre formulário de negociação, preview e fechamento.
 */
export function calcularPropostaComercial(ficha, catalogoProdutos = []) {
  const catUpper = String(ficha?.categoria_produto || 'GIANTS').toUpperCase();

  const prodSelecionado =
    catalogoProdutos.find((p) => p.nome === ficha?.produto_nome) ||
    catalogoProdutos.find(
      (p) => String(p.categoria || '').toUpperCase() === catUpper && p.tipo_item === 'PRINCIPAL'
    );

  const valorBase = prodSelecionado
    ? Number(prodSelecionado.valor_base)
    : PRECOS_BASE_FALLBACK[ficha?.produto_nome] || 279000;

  const itemAdicional = catalogoProdutos.find(
    (p) => String(p.categoria || '').toUpperCase() === catUpper && p.tipo_item === 'ADICIONAL'
  );
  const adicionalUnitario = itemAdicional
    ? Number(itemAdicional.valor_base)
    : ADICIONAL_SOCIO_FALLBACK[catUpper] ?? 0;

  const socios = Math.max(1, Number(ficha?.socios) || 1);
  const totalAdicionais = (socios - 1) * adicionalUnitario;
  const contrato = valorBase + totalAdicionais;
  const desconto = Math.max(0, Number(ficha?.desconto) || 0);

  const valorNegociado = Math.max(0, contrato - desconto);
  const entrada = Math.max(0, Number(ficha?.valor_entrada) || 0);
  const cashback = catUpper === 'PAC' ? 0 : Math.max(0, Number(ficha?.cashback) || 0);
  const entradaComplementar = Math.max(0, Number(ficha?.valor_entrada_complementar) || 0);
  const permuta = Math.max(0, Number(ficha?.valor_permuta) || 0);
  const saldo = Math.max(0, valorNegociado - entrada - entradaComplementar - permuta - cashback);
  const parcelas = Math.max(1, Number(ficha?.parcelas) || 1);
  const valorParcela = saldo > 0 ? saldo / parcelas : 0;

  const motivosAprovacao = [];
  if (desconto > 0) {
    motivosAprovacao.push(`Desconto concedido: R$ ${desconto.toLocaleString('pt-BR')}`);
  }
  if (permuta > 0) {
    motivosAprovacao.push(`Abatimento em Permuta: R$ ${permuta.toLocaleString('pt-BR')}`);
  }
  if (valorParcela > 0 && entrada + 0.05 < valorParcela) {
    motivosAprovacao.push(
      `Entrada de R$ ${entrada.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} abaixo do mínimo de 1 parcela (R$ ${valorParcela.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`
    );
  }
  if (ficha?.forma_restante === 'Boleto') {
    motivosAprovacao.push('Restante em Boleto bancário (requer 2 aprovadores)');
  }
  if (ficha?.desc_dif?.trim()) {
    motivosAprovacao.push('Condição especial declarada');
  }

  return {
    entradaComplementar,
    permuta,
    valorBase,
    adicionalUnitario,
    totalAdicionais,
    contrato,
    desconto,
    valorNegociado,
    entrada,
    cashback,
    saldo,
    parcelas,
    valorParcela,
    precisaAprovacao: motivosAprovacao.length > 0,
    motivosAprovacao
  };
}
