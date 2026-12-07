const ALIASES = {
  nome_participante: [
    'nome_participante', 'nome completo', 'nome', 'participante', 'aluno', 'lead', 'cliente', 'full name', 'name'
  ],
  nome_cracha: [
    'nome_cracha', 'nome cracha', 'cracha', 'apelido', 'nome no cracha'
  ],
  empresa: [
    'empresa', 'razao social', 'razao_social', 'company', 'organizacao', 'negocio'
  ],
  nome_fantasia: [
    'nome_fantasia', 'nome fantasia', 'fantasia', 'marca'
  ],
  cnpj: [
    'cnpj', 'cnpj empresa', 'documento empresa'
  ],
  cpf: [
    'cpf', 'documento', 'cpf participante'
  ],
  cpf_cnpj: [
    'cpf_cnpj', 'cpf/cnpj', 'cpf cnpj', 'documento fiscal'
  ],
  telefone: [
    'telefone', 'fone', 'phone', 'telefone fixo', 'tel'
  ],
  whatsapp: [
    'whatsapp', 'whats', 'celular', 'mobile', 'telefone celular', 'zap'
  ],
  email: [
    'email', 'e-mail', 'e mail', 'correio eletronico'
  ],
  cargo: [
    'cargo', 'funcao', 'role', 'posicao', 'titulo'
  ],
  faturamento: [
    'faturamento', 'faturamento anual', 'faturamento mensal', 'receita', 'faturamento_anual'
  ],
  numero_colaboradores: [
    'numero_colaboradores', 'colaboradores', 'funcionarios', 'headcount', 'qtd colaboradores', 'qtd funcionarios', 'equipe'
  ],
  nicho: [
    'nicho', 'segmento', 'ramo', 'setor', 'categoria empresa', 'atuacao'
  ],
  cidade: [
    'cidade', 'municipio', 'city'
  ],
  estado: [
    'estado', 'uf', 'state'
  ],
  membro_giants: [
    'membro_giants', 'membro giants', 'giants', 'e giants', 'eh giants', 'socio giants'
  ],
  almoco_pago: [
    'almoco_pago', 'almoco pago', 'almoco', 'status almoco', 'pago almoco'
  ],
  cortesia_almoco: [
    'cortesia_almoco', 'cortesia almoco', 'cortesia'
  ],
  valor_almoco: [
    'valor_almoco', 'valor almoco', 'preco almoco'
  ],
  cashback: [
    'cashback', 'credito cashback', 'valor cashback'
  ],
  valor_investido_pac_ae: [
    'valor_investido_pac_ae', 'investido pac/ae', 'investido pac ae', 'pac/ae', 'valor pac', 'valor ae'
  ],
  inscricao_externa_id: [
    'inscricao_externa_id', 'inscricao', 'id inscricao', 'id externo', 'codigo inscricao', 'id', 'pedido'
  ],
  origem: [
    'origem', 'canal', 'fonte', 'utm_source'
  ],
  numero_ingresso: [
    'n ingresso', 'no ingresso', 'numero ingresso', 'numero do ingresso', 'ingresso', 'ticket', 'codigo ingresso'
  ],
  status_ingresso: [
    'status', 'status ingresso', 'situacao', 'status do ingresso'
  ],
  tipo_ingresso: [
    'tipo de ingresso', 'tipo ingresso', 'categoria ingresso', 'lote', 'modalidade'
  ],
  comprador_nome: [
    'comprador', 'nome comprador', 'titular compra', 'buyer'
  ],
  marcadores: [
    'marcadores', 'marcador', 'tags', 'tag', 'etiquetas'
  ],
  checkin_status: [
    'check in', 'checkin', 'check-in', 'presenca', 'credenciado'
  ]
};

export function normalizarChaveColuna(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();
}

export function soDigitos(val) {
  return String(val || '').replace(/\D+/g, '');
}

export function parseNumeroBR(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;

  let limpo = String(val)
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .trim();

  if (!limpo) return null;

  // Formato BR: 1.234.567,89 -> 1234567.89
  if (limpo.includes(',')) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    // Milhar com ponto sem decimal: 1.500.000 -> 1500000
    limpo = limpo.replace(/\./g, '');
  }

  const num = Number(limpo);
  return Number.isFinite(num) ? num : null;
}

export function parseBooleanoBR(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val > 0;
  const norm = normalizarChaveColuna(val);
  if (!norm) return false;
  return ['sim', 's', 'yes', 'y', 'true', '1', 'pago', 'confirmado', 'ativo', 'giants'].includes(norm);
}

function detectarSeparador(texto) {
  const primeiraLinha = String(texto || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) || '';

  if (primeiraLinha.includes('\t')) return '\t';
  const qtdPontoVirgula = (primeiraLinha.match(/;/g) || []).length;
  const qtdVirgula = (primeiraLinha.match(/,/g) || []).length;
  if (qtdPontoVirgula >= qtdVirgula && qtdPontoVirgula > 0) return ';';
  return ',';
}

function parseLinhasDelimitadas(texto, separador) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(texto || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === separador) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
}

function mapearCabecalho(colunas) {
  const mapaColunaParaCampo = new Map();
  const camposJaMapeados = new Set();

  colunas.forEach((col, idx) => {
    const chave = normalizarChaveColuna(col);
    if (!chave) return;

    for (const [campoDestino, aliases] of Object.entries(ALIASES)) {
      if (camposJaMapeados.has(campoDestino)) continue;
      if (aliases.includes(chave)) {
        mapaColunaParaCampo.set(idx, campoDestino);
        camposJaMapeados.add(campoDestino);
        break;
      }
    }
  });

  return mapaColunaParaCampo;
}

export function interpretarBaseImportacao(conteudoBruto) {
  const texto = String(conteudoBruto || '').trim();
  if (!texto) {
    return {
      colunasDetectadas: [],
      camposMapeados: [],
      registros: [],
      invalidos: [],
      gruposEmpresa: [],
      resumo: {
        totalLinhas: 0,
        validos: 0,
        invalidos: 0,
        empresasUnicas: 0,
        sociosAgrupados: 0,
        giants: 0
      }
    };
  }

  const separador = detectarSeparador(texto);
  const linhas = parseLinhasDelimitadas(texto, separador);
  if (linhas.length === 0) {
    return interpretarBaseImportacao('');
  }

  const primeiraLinha = linhas[0];
  const mapaCab = mapearCabecalho(primeiraLinha);
  const temCabecalhoReconhecido = mapaCab.size > 0;

  // Se nao houver cabecalho reconhecido, assume ordem padrao: Nome | Empresa | CNPJ | Telefone | Email
  const mapaEfetivo = temCabecalhoReconhecido
    ? mapaCab
    : new Map([
        [0, 'nome_participante'],
        [1, 'empresa'],
        [2, 'cnpj'],
        [3, 'whatsapp'],
        [4, 'email']
      ]);

  const dadosLinhas = temCabecalhoReconhecido ? linhas.slice(1) : linhas;
  const registros = [];
  const invalidos = [];

  dadosLinhas.forEach((celulas, idx) => {
    const numLinha = temCabecalhoReconhecido ? idx + 2 : idx + 1;
    const bruto = {};

    mapaEfetivo.forEach((campo, colIdx) => {
      bruto[campo] = celulas[colIdx] ?? '';
    });

    const nome = String(bruto.nome_participante || '').trim();
    if (!nome) {
      invalidos.push({
        linha: numLinha,
        motivo: 'Nome do participante não informado',
        celulas
      });
      return;
    }

    const primeiroNome = nome.split(/\s+/)[0] || nome;
    const cracha = String(bruto.nome_cracha || '').trim() || primeiroNome;
    const empresa = String(bruto.empresa || '').trim() || nome;
    const nomeFantasia = String(bruto.nome_fantasia || '').trim() || null;
    const cnpjDigits = soDigitos(bruto.cnpj || bruto.cpf_cnpj);
    const cpfDigits = soDigitos(bruto.cpf);
    const docFinal = cnpjDigits || cpfDigits || soDigitos(bruto.cpf_cnpj);
    const whatsDigits = soDigitos(bruto.whatsapp || bruto.telefone);
    const telDigits = soDigitos(bruto.telefone || bruto.whatsapp);
    const email = String(bruto.email || '').trim().toLowerCase() || null;
    const cargo = String(bruto.cargo || '').trim() || null;
    const faturamento = parseNumeroBR(bruto.faturamento);
    const colabNum = parseNumeroBR(bruto.numero_colaboradores);
    const numeroColaboradores = colabNum !== null ? Math.max(0, Math.round(colabNum)) : null;
    const nicho = String(bruto.nicho || '').trim() || null;
    const cidade = String(bruto.cidade || '').trim() || null;
    const estado = String(bruto.estado || '').trim().toUpperCase().slice(0, 2) || null;
    const membroGiants = parseBooleanoBR(bruto.membro_giants);
    const almocoPago = parseBooleanoBR(bruto.almoco_pago);
    const cortesiaAlmoco = parseBooleanoBR(bruto.cortesia_almoco);
    const valorAlmoco = parseNumeroBR(bruto.valor_almoco);
    const cashback = parseNumeroBR(bruto.cashback);
    const valorInvestidoPacAe = parseNumeroBR(bruto.valor_investido_pac_ae);
    const numeroIngresso = String(bruto.numero_ingresso || bruto.inscricao_externa_id || '').trim() || null;
    const statusIngresso = String(bruto.status_ingresso || '').trim() || 'Ativo';
    const tipoIngresso = String(bruto.tipo_ingresso || '').trim() || null;
    const compradorNome = String(bruto.comprador_nome || '').trim() || null;
    const marcadores = String(bruto.marcadores || '').trim() || null;
    const checkinRaw = String(bruto.checkin_status || '').trim();
    const checkinRealizado = parseBooleanoBR(checkinRaw) || /realizado|feito|ok|presente|credenciado/i.test(checkinRaw);
    const inscricaoExternaId = numeroIngresso || String(bruto.inscricao_externa_id || '').trim() || null;
    const origem = String(bruto.origem || '').trim() || (numeroIngresso ? 'EDUZZ_EXTERNO' : 'importacao_base');
    const empresaFinal = String(bruto.empresa || '').trim() || compradorNome || nome;
    const almocoAutoIngresso =
      almocoPago ||
      /(vip|almoco|almoço|full|black|diamond|camarote)/i.test(`${tipoIngresso || ''} ${marcadores || ''}`);

    registros.push({
      linha: numLinha,
      nome_participante: nome,
      nome_cracha: cracha,
      empresa: empresaFinal,
      nome_fantasia: nomeFantasia,
      cnpj: cnpjDigits || null,
      cpf: cpfDigits || null,
      cpf_cnpj: docFinal || null,
      telefone: telDigits || null,
      whatsapp: whatsDigits || null,
      email,
      cargo,
      faturamento,
      numero_colaboradores: numeroColaboradores,
      nicho,
      cidade,
      estado,
      membro_giants: membroGiants,
      almoco_pago: almocoAutoIngresso,
      cortesia_almoco: cortesiaAlmoco,
      valor_almoco: valorAlmoco,
      cashback,
      valor_investido_pac_ae: valorInvestidoPacAe,
      inscricao_externa_id: inscricaoExternaId,
      numero_ingresso: numeroIngresso,
      status_ingresso: statusIngresso,
      tipo_ingresso: tipoIngresso,
      comprador_nome: compradorNome,
      marcadores,
      checkin_realizado: checkinRealizado,
      origem
    });
  });

  // Agrupamento por CNPJ (ou nome normalizado da empresa) para detectar socios
  const mapaGrupos = new Map();
  for (const reg of registros) {
    const chaveGrupo = reg.cnpj
      ? `cnpj:${reg.cnpj}`
      : `emp:${normalizarChaveColuna(reg.empresa)}`;
    if (!mapaGrupos.has(chaveGrupo)) {
      mapaGrupos.set(chaveGrupo, {
        chave: chaveGrupo,
        empresa: reg.empresa,
        cnpj: reg.cnpj,
        membros: []
      });
    }
    mapaGrupos.get(chaveGrupo).membros.push(reg);
  }

  const gruposEmpresa = Array.from(mapaGrupos.values()).sort((a, b) => b.membros.length - a.membros.length);
  const sociosAgrupados = gruposEmpresa.reduce(
    (acc, g) => acc + (g.membros.length > 1 ? g.membros.length : 0),
    0
  );

  const camposMapeadosLista = Array.from(mapaEfetivo.values());
  const isEventoExternoEduzz =
    camposMapeadosLista.includes('numero_ingresso') ||
    camposMapeadosLista.includes('tipo_ingresso') ||
    camposMapeadosLista.includes('comprador_nome');

  return {
    colunasDetectadas: primeiraLinha,
    camposMapeados: camposMapeadosLista,
    isEventoExternoEduzz,
    registros,
    invalidos,
    gruposEmpresa,
    resumo: {
      totalLinhas: dadosLinhas.length,
      validos: registros.length,
      invalidos: invalidos.length,
      empresasUnicas: gruposEmpresa.length,
      sociosAgrupados,
      giants: registros.filter((r) => r.membro_giants).length,
      checkins: registros.filter((r) => r.checkin_realizado).length
    }
  };
}