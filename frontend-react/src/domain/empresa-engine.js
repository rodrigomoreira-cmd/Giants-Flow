const EMPRESAS_GENERICAS = new Set([
  '',
  'empresa sga',
  'sem empresa',
  'empresa não informada',
  'empresa nao informada'
]);

export function limparDocumento(doc) {
  return String(doc || '').replace(/\D/g, '');
}

export function sanitizarNomeEmpresa(nome) {
  const limpo = String(nome || '').trim();
  return limpo || 'Empresa SGA';
}

export function isMembroGiants(registro) {
  if (!registro) return false;
  return (
    Boolean(registro.membro_giants) ||
    String(registro.origem || '').trim().toUpperCase() === 'GIANTS'
  );
}

export function gerarChaveEmpresa(registro) {
  if (!registro) return 'id:0';
  if (isMembroGiants(registro)) {
    return `giants:id:${registro.id}`;
  }
  const cnpj = limparDocumento(registro.cnpj || registro.cpf_cnpj);
  if (cnpj.length === 14) {
    return `cnpj:${cnpj}`;
  }
  const empNorm = String(registro.empresa || '').trim().toLowerCase();
  if (!EMPRESAS_GENERICAS.has(empNorm)) {
    return `emp:${empNorm}`;
  }
  return `id:${registro.id}`;
}

export function participaAlmoco(registro) {
  if (!registro) return false;
  return (
    Boolean(registro.almoco_pago) ||
    Boolean(registro.cortesia_almoco) ||
    Number(registro.valor_almoco || 0) > 0
  );
}
