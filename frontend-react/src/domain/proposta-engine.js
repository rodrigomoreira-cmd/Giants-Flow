export function calcularResumoProposta(dados = {}) {
  const valorTabela = Math.max(0, Number(dados.valorTabela ?? dados.valor_tabela ?? 0));
  const desconto = Math.max(0, Number(dados.desconto ?? 0));
  const valorNegociado = Math.max(
    0,
    Number(dados.valorTotal ?? dados.valor_total ?? Math.max(0, valorTabela - desconto))
  );

  const categoriaRaw = String(
    dados.categoriaProduto || dados.categoria_produto || dados.produtoNome || 'GIANTS'
  ).toUpperCase();
  const categoria = categoriaRaw.includes('PAC')
    ? 'PAC'
    : categoriaRaw.includes('AE') || categoriaRaw.includes('ACELERADOR')
    ? 'AE'
    : 'GIANTS';

  const cashbackBruto = Math.max(0, Number(dados.cashback ?? 0));
  const cashbackEfetivo = categoria === 'PAC' ? 0 : cashbackBruto;
  const permuta = Math.max(0, Number(dados.permuta ?? dados.valor_permuta ?? 0));

  const valorLiquido = Math.max(0, valorNegociado - cashbackEfetivo - permuta);
  const entrada1 = Math.max(0, Number(dados.valorEntrada ?? dados.valor_entrada ?? 0));
  const entrada2 = Math.max(0, Number(dados.entradaComplementar ?? dados.valor_entrada_complementar ?? 0));
  const totalEntradas = entrada1 + entrada2;

  const saldoRestante = Math.max(0, valorLiquido - totalEntradas);
  const parcelas = Math.max(1, Number(dados.quantidadeParcelas ?? dados.quantidade_parcelas ?? 1));
  const valorParcela = parcelas > 0 ? Number((saldoRestante / parcelas).toFixed(2)) : saldoRestante;

  const motivosAlcada = Array.isArray(dados.motivosAlcada) ? [...dados.motivosAlcada] : [];
  if (desconto > 0 && motivosAlcada.length === 0) {
    motivosAlcada.push(`Desconto concedido de R$ ${desconto.toFixed(2)}`);
  }
  if (permuta > 0 && !motivosAlcada.some((m) => m.toLowerCase().includes('permuta'))) {
    motivosAlcada.push(`Permuta aplicada de R$ ${permuta.toFixed(2)}`);
  }
  const obs = String(dados.observacoes || '').trim();
  if (obs && !motivosAlcada.some((m) => m.includes(obs))) {
    motivosAlcada.push(`Condição especial: ${obs}`);
  }

  return {
    categoria,
    valorTabela,
    desconto,
    valorNegociado,
    cashbackEfetivo,
    permuta,
    valorLiquido,
    entrada1,
    entrada2,
    totalEntradas,
    saldoRestante,
    parcelas,
    valorParcela,
    exigeAlcadaComercial: motivosAlcada.length > 0,
    motivosAlcada
  };
}
