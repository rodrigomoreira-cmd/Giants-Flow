import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useTurma } from '../context/TurmaContext';
import { alertaSistema, confirmarSistema } from '../context/ModalContext';
import { interpretarBaseImportacao } from '../domain/importador-base';
import * as XLSX from 'xlsx';

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtNum = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 });

const formatarDataBR = (iso) => {
  if (!iso) return 'Data não definida';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return 'Data não definida';
  return dt.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};

const paraInputDate = (iso) => {
  if (!iso) return '';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
};

const BADGE_STATUS = {
  AO_VIVO: { label: 'AO VIVO NO EVENTO', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  PREPARACAO: { label: 'EM PREPARAÇÃO', bg: '#fef3c7', color: '#92400e', border: '#fde68a' },
  ENCERRADA: { label: 'ENCERRADA', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }
};

export default function AdminCohorts() {
  const navigate = useNavigate();
  const { turmaSelecionada, mudarTurma, recarregarTurmas } = useTurma();
  const [turmas, setTurmas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtroOrigem, setFiltroOrigem] = useState('INTERNOS'); // INTERNOS | EXTERNOS | TODOS
  const [abaPrincipal, setAbaPrincipal] = useState('EVENTOS'); // EVENTOS | ENTRADA
  const [filtroStatus, setFiltroStatus] = useState('TODAS'); // ATIVAS | TODAS | ENCERRADAS

  const ehEventoEntrada = (t) => {
    const tipo = String(t?.tipo_evento || '').trim().toLowerCase();
    const origem = String(t?.origem_externa || '').trim().toLowerCase();
    return (
      tipo.includes('externo') ||
      tipo.includes('eduzz') ||
      tipo.includes('blinket') ||
      tipo.includes('entrada') ||
      origem.includes('blinket') ||
      origem.includes('eduzz')
    );
  };

  const ehEventoExterno = (t) => {
    const tipo = String(t?.tipo_evento || '').trim().toLowerCase();
    const origem = String(t?.origem_externa || '').trim().toLowerCase();
    return (
      tipo.includes('externo') ||
      tipo.includes('eduzz') ||
      tipo.includes('blinket') ||
      origem.includes('blinket') ||
      origem.includes('eduzz')
    );
  };
  const [turmaOperacionalId, setTurmaOperacionalId] = useState(() => String(localStorage.getItem('turma_ativa_id') || '1491'));

  // Modal de Importacao Inteligente de Base (Excel / Colar Tabela / CSV)
  const [turmaImportacao, setTurmaImportacao] = useState(null);
  const [textoBaseImportacao, setTextoBaseImportacao] = useState('');
  const [importandoBase, setImportandoBase] = useState(false);
  const [resultadoImportacao, setResultadoImportacao] = useState(null);
  const [saudeSync, setSaudeSync] = useState([]);

  // Modal de Criação / Edição
  const [modalAberto, setModalAberto] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [form, setForm] = useState({
    codigo: '',
    nome: '',
    data_inicio: '',
    data_fim: '',
    status_evento: 'AO_VIVO',
    ativa: true,
    meta_competencia: '',
    meta_caixa: '',
    tipo_evento: 'INTERNO',
    eduzz_evento_id: '',
    qtd_mesas: 40
  });

  const carregarTurmas = async () => {
    try {
      setCarregando(true);
      const [dados, health] = await Promise.all([
        api.get('/turmas'),
        api.get('/sync-health').catch(() => [])
      ]);
      setSaudeSync(Array.isArray(health) ? health : []);
      const lista = Array.isArray(dados) ? dados : [];
      setTurmas(lista);
    } catch (err) {
      try {
        const aux = await api.get('/auxiliares');
        setTurmas(aux.turmas || []);
      } catch (_) {
        setTurmas([]);
      }
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregarTurmas();
  }, []);

  const definirTurmaOperacional = (t, irParaWarRoom = false) => {
    const idStr = String(t.id);
    const rotulo = t.codigo ? `[${t.codigo}] ${t.nome}` : t.nome;
    localStorage.setItem('turma_ativa_id', idStr);
    localStorage.setItem('turma_ativa_nome', t.nome);
    localStorage.setItem('turma_ativa_label', rotulo);
    setTurmaOperacionalId(idStr);
    mudarTurma(idStr);
    window.dispatchEvent(new Event('storage'));
    if (irParaWarRoom) {
      navigate('/war-room');
    } else {
      alertaSistema(`Turma operacional alterada para:\n#${t.id} — ${rotulo}`);
    }
  };

  const abrirModalNova = () => {
    setEditandoId(null);
    setForm({
      codigo: '',
      nome: '',
      data_inicio: '',
      data_fim: '',
      status_evento: 'AO_VIVO',
      ativa: true,
      meta_competencia: '',
      meta_caixa: '',
      tipo_evento: 'INTERNO',
      eduzz_evento_id: '',
    eduzz_evento_id: '',
      qtd_mesas: 40
    });
    setModalAberto(true);
  };

  const abrirModalEdicao = (t) => {
    setEditandoId(t.id);
    const st = t.status_evento || (t.ativa ? 'AO_VIVO' : 'ENCERRADA');
    setForm({
      codigo: t.codigo || '',
      nome: t.nome || '',
      data_inicio: paraInputDate(t.data_inicio),
      data_fim: paraInputDate(t.data_fim),
      status_evento: st,
      ativa: Boolean(t.ativa),
      meta_competencia: Number(t.meta_competencia || 0) > 0 ? String(t.meta_competencia) : '',
      meta_caixa: Number(t.meta_caixa || 0) > 0 ? String(t.meta_caixa) : '',
      tipo_evento: t.tipo_evento || 'INTERNO',
      eduzz_evento_id: t.eduzz_evento_id || '',
      qtd_mesas: Number(t.qtd_mesas || 40)
    });
    setModalAberto(true);
  };

  const salvarTurma = async (e) => {
    e.preventDefault();
    if (!form.nome.trim()) return;

    const payload = {
      codigo: form.codigo.trim() || null,
      nome: form.nome.trim(),
      data_inicio: form.data_inicio ? `${form.data_inicio}T03:00:00Z` : null,
      data_fim: form.data_fim ? `${form.data_fim}T23:59:59Z` : null,
      status_evento: form.status_evento,
      ativa: form.status_evento !== 'ENCERRADA',
      meta_competencia: Number(form.meta_competencia) || 0,
      meta_caixa: Number(form.meta_caixa) || 0,
      tipo_evento: form.tipo_evento || 'INTERNO',
      eduzz_evento_id: form.eduzz_evento_id?.trim() || null,
      qtd_mesas: Number(form.qtd_mesas) || 40
    };

    try {
      setSalvando(true);
      if (editandoId) {
        await api.put(`/turmas/${editandoId}`, payload);
      } else {
        await api.post('/turmas', payload);
      }
      setModalAberto(false);
      await carregarTurmas();
      await recarregarTurmas();
    } catch (err) {
      alertaSistema('Erro ao salvar turma: ' + err.message);
    } finally {
      setSalvando(false);
    }
  };

  const alternarStatusAtiva = async (t) => {
    const novaAtiva = !t.ativa;
    const novoStatus = novaAtiva ? 'AO_VIVO' : 'ENCERRADA';
    try {
      await api.patch(`/turmas/${t.id}/status`, { ativa: novaAtiva, status_evento: novoStatus });
      setTurmas((prev) =>
        prev.map((item) => (item.id === t.id ? { ...item, ativa: novaAtiva, status_evento: novoStatus } : item))
      );
      await recarregarTurmas();
    } catch (err) {
      alertaSistema('Erro ao alterar status da turma: ' + err.message);
    }
  };

  const excluirTurma = async (t) => {
    if (!(await confirmarSistema(`Deseja excluir a turma #${t.id} — ${t.nome}?`, { tipo: 'erro', titulo: 'Excluir Turma', textoConfirmar: 'Excluir Turma', corConfirmar: '#dc2626' }))) return;
    try {
      await api.delete(`/turmas/${t.id}`);
      setTurmas((prev) => prev.filter((item) => item.id !== t.id));
      await recarregarTurmas();
    } catch (err) {
      alertaSistema(err.message || 'Não foi possível excluir esta turma.');
    }
  };

  const contadoresOrigem = useMemo(() => {
    let internos = 0;
    let externos = 0;
    for (const t of turmas) {
      if (ehEventoExterno(t)) externos += 1;
      else internos += 1;
    }
    return { internos, externos, todos: turmas.length };
  }, [turmas]);

  const turmasPorOrigem = useMemo(() => {
    if (filtroOrigem === 'INTERNOS') return turmas.filter((t) => !ehEventoExterno(t));
    if (filtroOrigem === 'EXTERNOS') return turmas.filter((t) => ehEventoExterno(t));
    return turmas;
  }, [turmas, filtroOrigem]);

  const resumoGeral = useMemo(() => {
    return turmasPorOrigem.reduce(
      (acc, t) => ({
        total: acc.total + 1,
        ativas: acc.ativas + (t.ativa ? 1 : 0),
        alunos: acc.alunos + Number(t.total_alunos || 0),
        competencia: acc.competencia + Number(t.competencia_total || 0)
      }),
      { total: 0, ativas: 0, alunos: 0, competencia: 0 }
    );
  }, [turmasPorOrigem]);

    const totaisAbas = useMemo(() => {
    let eventos = 0;
    let entrada = 0;
    for (const t of turmas) {
      if (ehEventoEntrada(t)) entrada += 1;
      else eventos += 1;
    }
    return { eventos, entrada };
  }, [turmas]);

  const turmasDaAba = useMemo(() => {
    return turmas.filter((t) =>
      abaPrincipal === 'ENTRADA' ? ehEventoEntrada(t) : !ehEventoEntrada(t)
    );
  }, [turmas, abaPrincipal]);

  const resumoGeral = useMemo(() => {
    return turmasDaAba.reduce(
      (acc, t) => ({
        total: acc.total + 1,
        ativas: acc.ativas + (t.ativa ? 1 : 0),
        alunos: acc.alunos + Number(t.total_alunos || 0),
        competencia: acc.competencia + Number(t.competencia_total || 0)
      }),
      { total: 0, ativas: 0, alunos: 0, competencia: 0 }
    );
  }, [turmasDaAba]);

  const previaImportacao = useMemo(
    () => interpretarBaseImportacao(textoBaseImportacao),
    [textoBaseImportacao]
  );

  const [sincronizandoEduzzId, setSincronizandoEduzzId] = useState(null);
  const [modalEventosEduzz, setModalEventosEduzz] = useState(false);
  const [buscandoEventosEduzz, setBuscandoEventosEduzz] = useState(false);
  const [importandoEventosEduzz, setImportandoEventosEduzz] = useState(false);
  const [listaEventosEduzz, setListaEventosEduzz] = useState([]);
  const [selecionadosEduzz, setSelecionadosEduzz] = useState({});
  const [sincronizarAlunosAoImportar, setSincronizarAlunosAoImportar] = useState(true);

  const abrirModalPuxarEventosEduzz = async () => {
    setModalEventosEduzz(true);
    setBuscandoEventosEduzz(true);
    setListaEventosEduzz([]);
    setSelecionadosEduzz({});
    try {
      const res = await api.get('/eduzz/eventos');
      const eventos = Array.isArray(res?.eventos) ? res.eventos : [];
      setListaEventosEduzz(eventos);
      const iniciais = {};
      eventos.forEach((ev) => {
        if (!ev.ja_importado) iniciais[ev.eduzz_evento_id] = true;
      });
      setSelecionadosEduzz(iniciais);
    } catch (err) {
      alertaSistema('Erro ao buscar eventos na Eduzz: ' + err.message);
    } finally {
      setBuscandoEventosEduzz(false);
    }
  };

  const confirmarImportacaoEventosEduzz = async () => {
    const escolhidos = listaEventosEduzz.filter((ev) => selecionadosEduzz[ev.eduzz_evento_id]);
    if (escolhidos.length === 0) {
      alertaSistema('Selecione pelo menos um evento para importar.');
      return;
    }
    try {
      setImportandoEventosEduzz(true);
      const res = await api.post('/eduzz/importar-eventos', {
        eventos: escolhidos,
        sincronizarAlunos: sincronizarAlunosAoImportar
      });
      setModalEventosEduzz(false);
      await carregarTurmas();
      await recarregarTurmas();
      const totalAlunos = (res.detalhes || []).reduce((acc, d) => acc + Number(d.qtdAlunos || 0), 0);
      alertaSistema(
        `Importação concluída!\n• ${res.totalImportados} evento(s) criado(s)/atualizado(s)\n• ${totalAlunos} participante(s) sincronizado(s) com as mesas e fichas.`
      );
    } catch (err) {
      alertaSistema('Erro ao importar eventos da Eduzz: ' + err.message);
    } finally {
      setImportandoEventosEduzz(false);
    }
  };

  const sincronizarEventoEduzz = async (t) => {
    const evId = String(t.eduzz_evento_id || '').trim();
    if (!evId) {
      alertaSistema('Configure primeiro o "ID do Evento / Produto na Eduzz" clicando em Editar / Metas.');
      return;
    }
    try {
      setSincronizandoEduzzId(t.id);
      const res = await api.post(`/turmas/${t.id}/sincronizar-eduzz`, { eduzzEventoId: evId });
      await carregarTurmas();
      await recarregarTurmas();
      alertaSistema(`Sincronização Eduzz concluída: ${res.sincronizados || 0} participante(s) atualizados nas mesas e fichas.`);
    } catch (err) {
      alertaSistema('Erro na sincronização API Eduzz: ' + err.message);
    } finally {
      setSincronizandoEduzzId(null);
    }
  };

  const abrirModalImportacao = (t) => {
    setTurmaImportacao(t);
    setTextoBaseImportacao('');
    setResultadoImportacao(null);
  };

  const baixarModeloCsv = () => {
    const cabecalho = [
      'Nome Completo',
      'Nome Crachá',
      'Empresa',
      'CNPJ',
      'CPF',
      'WhatsApp',
      'E-mail',
      'Cargo',
      'Faturamento',
      'Colaboradores',
      'Nicho',
      'Cidade',
      'Estado',
      'GIANTS',
      'Almoço Pago',
      'Cashback',
      'Investido PAC/AE',
      'Inscrição'
    ].join(';');

    const exemplo1 = [
      'João da Silva',
      'João Silva',
      'Silva & Associados Ltda',
      '12.345.678/0001-90',
      '123.456.789-00',
      '(11) 99999-1111',
      'joao@silva.com.br',
      'Sócio Diretor',
      'R$ 4.500.000,00',
      '35',
      'Serviços B2B',
      'São Paulo',
      'SP',
      'Sim',
      'Sim',
      'R$ 5.000,00',
      'R$ 15.000,00',
      'INS-1001'
    ].join(';');

    const exemplo2 = [
      'Maria Oliveira Silva',
      'Maria Silva',
      'Silva & Associados Ltda',
      '12.345.678/0001-90',
      '987.654.321-11',
      '(11) 99999-2222',
      'maria@silva.com.br',
      'Sócia Financeira',
      'R$ 4.500.000,00',
      '35',
      'Serviços B2B',
      'São Paulo',
      'SP',
      'Não',
      'Sim',
      'R$ 0,00',
      'R$ 0,00',
      'INS-1002'
    ].join(';');

    const csvConteudo = '\uFEFF' + [cabecalho, exemplo1, exemplo2].join('\r\n');
    const blob = new Blob([csvConteudo], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo_importacao_giants_flow.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const baixarModeloEduzzCsv = () => {
    const cabecalho = [
      'Participante',
      'Nº ingresso',
      'Status',
      'Tipo de ingresso',
      'Comprador',
      'Marcadores',
      'Check-in',
      'Ações'
    ].join(';');

    const ex1 = [
      'Carlos Eduardo Mendes',
      'EDZ-900145',
      'Ativo',
      'Ingresso VIP + Almoço',
      'Mendes Logística Ltda',
      'VIP; Almoço Pago',
      'Realizado',
      ''
    ].join(';');

    const ex2 = [
      'Fernanda Souza Lima',
      'EDZ-900146',
      'Ativo',
      'Ingresso Standard',
      'Fernanda Souza Lima',
      'Lead Externo',
      'Pendente',
      ''
    ].join(';');

    const csvConteudo = '\uFEFF' + [cabecalho, ex1, ex2].join('\r\n');
    const blob = new Blob([csvConteudo], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo_evento_externo_eduzz_blinket.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const lerArquivoBase = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const nome = file.name.toLowerCase();

    if (nome.endsWith('.xlsx') || nome.endsWith('.xls')) {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const primeiraAba = wb.SheetNames[0];
      const csvGerado = XLSX.utils.sheet_to_csv(wb.Sheets[primeiraAba], { FS: ';' });
      setTextoBaseImportacao(csvGerado);
    } else {
      const buffer = await file.arrayBuffer();
      let txt = new TextDecoder('utf-8').decode(buffer);
      if (txt.includes('\uFFFD')) {
        txt = new TextDecoder('iso-8859-1').decode(buffer);
      }
      setTextoBaseImportacao(txt);
    }

    setResultadoImportacao(null);
    e.target.value = '';
  };

  const confirmarImportacaoBase = async () => {
    if (!turmaImportacao || previaImportacao.registros.length === 0) return;
    try {
      setImportandoBase(true);
      setResultadoImportacao(null);
      const res = await api.post(`/turmas/${turmaImportacao.id}/importar-base`, {
        conteudo: textoBaseImportacao
      });
      setResultadoImportacao(res);
      await carregarTurmas();
      await recarregarTurmas();
    } catch (err) {
      alertaSistema('Erro na importação da base: ' + err.message);
    } finally {
      setImportandoBase(false);
    }
  };

  const turmasFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return turmasPorOrigem.filter((t) => {
      if (filtroStatus === 'ATIVAS' && !t.ativa) return false;
      if (filtroStatus === 'ENCERRADAS' && t.ativa) return false;
      if (!q) return true;
      return (
        String(t.id).includes(q) ||
        String(t.codigo || '').toLowerCase().includes(q) ||
        String(t.nome || '').toLowerCase().includes(q)
      );
    });
  }, [turmasPorOrigem, busca, filtroStatus]);

  return (
    <div style={{ padding: '1.75rem 2rem', width: '100%', maxWidth: '1480px', margin: '0 auto', boxSizing: 'border-box' }}>
      {/* CABEÇALHO */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <span style={{ fontSize: '0.76rem', fontWeight: '800', color: '#ff5722', background: '#fff7ed', padding: '0.22rem 0.6rem', borderRadius: '6px', textTransform: 'uppercase' }}>
            Administração Geral • Sincronizado com Banco de Dados
          </span>
          <h1 style={{ fontSize: '1.7rem', fontWeight: '800', color: '#0f172a', margin: '0.3rem 0 0 0' }}>
            Turmas & Eventos Presenciais
          </h1>
          <p style={{ color: '#64748b', fontSize: '0.88rem', margin: '0.2rem 0 0 0' }}>
            Gerencie as edições vindas do banco, defina a turma operacional ativa, acompanhe inscritos reais e configure metas do War Room.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={carregarTurmas}
            style={{
              background: '#ffffff',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              padding: '0.62rem 1rem',
              borderRadius: '10px',
              fontWeight: '700',
              fontSize: '0.84rem',
              cursor: 'pointer'
            }}
          >
            Atualizar Lista
          </button>

          <button
            type="button"
            onClick={abrirModalPuxarEventosEduzz}
            style={{
              background: '#6d28d9',
              color: '#fff',
              border: 'none',
              padding: '0.65rem 1.15rem',
              borderRadius: '10px',
              fontWeight: '800',
              fontSize: '0.84rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 2px 8px rgba(109,40,217,0.28)'
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '1.1rem' }}>cloud_download</span>
            Puxar Eventos da Eduzz
          </button>

          <button
            type="button"
            onClick={abrirModalNova}
            style={{
              background: '#ff5722',
              color: '#fff',
              border: 'none',
              padding: '0.65rem 1.25rem',
              borderRadius: '10px',
              fontWeight: '800',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 2px 8px rgba(255,87,34,0.3)'
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '1.15rem' }}>add_circle</span>
            Nova Turma Manual
          </button>
        </div>
      </div>

      {/* KPIs CONSOLIDADOS DO BANCO */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        <div style={{ background: '#0f172a', color: '#fff', borderRadius: '12px', padding: '1rem 1.2rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#94a3b8', textTransform: 'uppercase' }}>
            Turmas no Banco de Dados
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: '900', color: '#fff', marginTop: '0.25rem' }}>
            {fmtNum(resumoGeral.total)}
          </div>
          <div style={{ fontSize: '0.76rem', color: '#fb923c', marginTop: '0.15rem', fontWeight: '700' }}>
            {resumoGeral.ativas} ativa(s) para operação
          </div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem 1.2rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>
            Turma Selecionada no Navegador
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: '900', color: '#ff5722', marginTop: '0.25rem' }}>
            #{turmaOperacionalId}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {turmas.find((t) => String(t.id) === turmaOperacionalId)?.nome || 'Turma Operacional Ativa'}
          </div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem 1.2rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>
            Total de Alunos ({filtroOrigem === 'INTERNOS' ? 'Internos' : filtroOrigem === 'EXTERNOS' ? 'Externos' : 'Todas as Turmas'})
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: '900', color: '#0f172a', marginTop: '0.25rem' }}>
            {fmtNum(resumoGeral.alunos)}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.15rem' }}>
            Linhas sincronizadas na tabela fichas
          </div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem 1.2rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#047857', textTransform: 'uppercase' }}>
            Competência Acumulada
          </div>
          <div style={{ fontSize: '1.55rem', fontWeight: '900', color: '#059669', marginTop: '0.25rem' }}>
            {fmtBRL(resumoGeral.competencia)}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.15rem' }}>
            Contratos fechados nas turmas
          </div>
        </div>
      </div>

      {/* ABAS DE SEPARAÇÃO: EVENTOS INTERNOS VS EXTERNOS */}
      <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.9rem', flexWrap: 'wrap' }}>
        {[
          { id: 'INTERNOS', label: `Eventos Internos (${contadoresOrigem.internos})`, cor: '#ff5722', bgAtivo: '#fff7ed' },
          { id: 'EXTERNOS', label: `Eventos Externos • Eduzz / Blinket (${contadoresOrigem.externos})`, cor: '#6d28d9', bgAtivo: '#f5f3ff' },
          { id: 'TODOS', label: `Todos os Eventos (${contadoresOrigem.todos})`, cor: '#0f172a', bgAtivo: '#f1f5f9' }
        ].map((cat) => {
          const ativo = filtroOrigem === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFiltroOrigem(cat.id)}
              style={{
                padding: '0.62rem 1.1rem',
                borderRadius: '10px',
                border: ativo ? `2px solid ${cat.cor}` : '1px solid #cbd5e1',
                background: ativo ? cat.bgAtivo : '#ffffff',
                color: ativo ? cat.cor : '#475569',
                fontWeight: '800',
                fontSize: '0.85rem',
                cursor: 'pointer',
                boxShadow: ativo ? '0 2px 6px rgba(15,23,42,0.06)' : 'none'
              }}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* ABAS PRINCIPAIS: EVENTOS VS EVENTOS DE ENTRADA */}
      <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '2px solid #e2e8f0', marginBottom: '1.1rem' }}>
        {[
          { id: 'EVENTOS', label: `Eventos (${totaisAbas.eventos})`, cor: '#ff5722', icon: 'event' },
          { id: 'ENTRADA', label: `Eventos de Entrada (${totaisAbas.entrada})`, cor: '#6d28d9', icon: 'confirmation_number' }
        ].map((aba) => {
          const ativa = abaPrincipal === aba.id;
          return (
            <button
              key={aba.id}
              type="button"
              onClick={() => setAbaPrincipal(aba.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.72rem 1.25rem',
                border: 'none',
                borderBottom: ativa ? `3px solid ${aba.cor}` : '3px solid transparent',
                marginBottom: '-2px',
                background: ativa ? '#ffffff' : 'transparent',
                color: ativa ? aba.cor : '#64748b',
                fontWeight: '800',
                fontSize: '0.9rem',
                cursor: 'pointer',
                borderRadius: '8px 8px 0 0'
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '1.1rem' }}>{aba.icon}</span>
              {aba.label}
            </button>
          );
        })}
      </div>

      {/* BARRA DE BUSCA E FILTRO */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '0.9rem 1.15rem', marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 280px' }}>
          <span className="material-symbols-outlined" style={{ position: 'absolute', left: '11px', top: '9px', color: '#94a3b8', fontSize: '1.15rem' }}>search</span>
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Filtrar por ID (ex: 1491), código (T-01491) ou nome do evento..."
            style={{ width: '100%', padding: '0.55rem 0.75rem 0.55rem 2.35rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.86rem', boxSizing: 'border-box' }}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {[
            { id: 'TODAS', label: `Todas (${turmasPorOrigem.length})` },
            { id: 'ATIVAS', label: `Ativas (${resumoGeral.ativas})` },
            { id: 'ENCERRADAS', label: `Inativas / Encerradas (${turmasPorOrigem.length - resumoGeral.ativas})` }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFiltroStatus(tab.id)}
              style={{
                padding: '0.48rem 0.9rem',
                borderRadius: '8px',
                border: filtroStatus === tab.id ? '1.5px solid #ff5722' : '1px solid #cbd5e1',
                background: filtroStatus === tab.id ? '#fff7ed' : '#ffffff',
                color: filtroStatus === tab.id ? '#c2410c' : '#475569',
                fontWeight: '800',
                fontSize: '0.8rem',
                cursor: 'pointer'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* GRID DE CARDS DAS TURMAS DO BANCO */}
      {carregando ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b', fontWeight: '700' }}>
          Carregando turmas do banco de dados...
        </div>
      ) : turmasFiltradas.length === 0 ? (
        <div style={{ padding: '3rem', textAlign: 'center', background: '#fff', borderRadius: '14px', border: '1px solid #e2e8f0', color: '#64748b' }}>
          Nenhuma turma encontrada para o filtro selecionado.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: '1.25rem' }}>
          {turmasFiltradas.map((t) => {
            const isOperacionalAtual = String(t.id) === turmaOperacionalId;
            const statusKey = t.status_evento || (t.ativa ? 'AO_VIVO' : 'ENCERRADA');
            const badge = BADGE_STATUS[statusKey] || (t.ativa ? BADGE_STATUS.AO_VIVO : BADGE_STATUS.ENCERRADA);
            const metaComp = Number(t.meta_competencia || 0);
            const compAtual = Number(t.competencia_total || 0);
            const pctMeta = metaComp > 0 ? Math.min(100, Math.round((compAtual / metaComp) * 100)) : 0;

            return (
              <div
                key={t.id}
                style={{
                  background: '#ffffff',
                  borderRadius: '14px',
                  border: isOperacionalAtual ? '2px solid #ff5722' : '1px solid #e2e8f0',
                  boxShadow: isOperacionalAtual ? '0 8px 24px rgba(255, 87, 34, 0.12)' : '0 1px 3px rgba(15, 23, 42, 0.04)',
                  padding: '1.35rem',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '1rem'
                }}
              >
                <div>
                  {/* TOPO DO CARD: ID + CÓDIGO + STATUS */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: '800', color: '#0f172a', background: '#f1f5f9', padding: '0.22rem 0.55rem', borderRadius: '6px', fontFamily: 'monospace' }}>
                        #{t.id}
                      </span>
                      {t.codigo && (
                        <span style={{ fontSize: '0.74rem', fontWeight: '800', color: '#ff5722', background: '#fff7ed', padding: '0.22rem 0.55rem', borderRadius: '6px' }}>
                          {t.codigo}
                        </span>
                      )}
                      {ehEventoExterno(t) && (
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: '800',
                            color: String(t.origem_externa || '').toLowerCase() === 'blinket' ? '#6d28d9' : '#1d4ed8',
                            background: String(t.origem_externa || '').toLowerCase() === 'blinket' ? '#f3e8ff' : '#dbeafe',
                            border: String(t.origem_externa || '').toLowerCase() === 'blinket' ? '1px solid #d8b4fe' : '1px solid #93c5fd',
                            padding: '0.2rem 0.55rem',
                            borderRadius: '6px'
                          }}
                        >
                          {String(t.origem_externa || '').toLowerCase() === 'blinket' ? 'BLINKET • EXTERNO' : 'EDUZZ • EXTERNO'}
                        </span>
                      )}
                      {isOperacionalAtual && (
                        <span style={{ fontSize: '0.68rem', fontWeight: '800', color: '#ffffff', background: '#ff5722', padding: '0.2rem 0.55rem', borderRadius: '6px' }}>
                          EM USO
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => alternarStatusAtiva(t)}
                      title="Clique para alternar entre Ativa (Ao Vivo) e Encerrada"
                      style={{
                        border: `1px solid ${badge.border}`,
                        background: badge.bg,
                        color: badge.color,
                        fontSize: '0.7rem',
                        fontWeight: '800',
                        padding: '0.24rem 0.6rem',
                        borderRadius: '6px',
                        cursor: 'pointer'
                      }}
                    >
                      ● {t.ativa ? badge.label : 'INATIVA / ENCERRADA'}
                    </button>
                  </div>

                  {/* NOME E DATA DO EVENTO */}
                  <h3 style={{ margin: '0.75rem 0 0.25rem', fontSize: '1.08rem', fontWeight: '800', color: '#0f172a', lineHeight: 1.3 }}>
                    {t.nome}
                  </h3>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <span>📅 Início: <strong>{formatarDataBR(t.data_inicio)}</strong></span>
                    {t.data_fim && <span>Fim: <strong>{formatarDataBR(t.data_fim)}</strong></span>}
                    <span>🪑 {t.qtd_mesas || 40} mesas</span>
                  </div>

                  {/* MÉTRICAS REAIS DO BANCO PARA ESTA TURMA */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.45rem', marginTop: '0.95rem', textAlign: 'center' }}>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.5rem 0.3rem' }}>
                      <div style={{ fontSize: '1.1rem', fontWeight: '900', color: '#0f172a' }}>{fmtNum(t.total_alunos)}</div>
                      <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#64748b' }}>Alunos</div>
                    </div>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.5rem 0.3rem' }}>
                      <div style={{ fontSize: '1.1rem', fontWeight: '900', color: '#0f172a' }}>{fmtNum(t.total_empresas)}</div>
                      <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#64748b' }}>CNPJs</div>
                    </div>
                    <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '8px', padding: '0.5rem 0.3rem' }}>
                      <div style={{ fontSize: '1.1rem', fontWeight: '900', color: '#ff5722' }}>{fmtNum(t.fichas_preenchidas)}</div>
                      <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#9a3412' }}>Fichas</div>
                    </div>
                    <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', padding: '0.5rem 0.3rem' }}>
                      <div style={{ fontSize: '1.1rem', fontWeight: '900', color: '#0369a1' }}>{fmtNum(t.giants_presentes)}</div>
                      <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#0369a1' }}>GIANTS</div>
                    </div>
                  </div>

                  {/* FINANCEIRO E META DA TURMA */}
                  {(Number(t.contratos_fechados || 0) > 0 || metaComp > 0) && (
                    <div style={{ marginTop: '0.8rem', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '9px', padding: '0.65rem 0.8rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                        <span style={{ color: '#475569', fontWeight: '700' }}>
                          {t.contratos_fechados} contrato(s) • Caixa: <strong>{fmtBRL(t.caixa_total)}</strong>
                        </span>
                        <strong style={{ color: '#059669' }}>{fmtBRL(compAtual)}</strong>
                      </div>
                      {metaComp > 0 && (
                        <div style={{ marginTop: '0.45rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: '#64748b', marginBottom: '0.2rem' }}>
                            <span>Meta Competência: {fmtBRL(metaComp)}</span>
                            <strong>{pctMeta}%</strong>
                          </div>
                          <div style={{ width: '100%', height: '6px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                            <div style={{ width: `${pctMeta}%`, height: '100%', background: '#ff5722' }} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* RODAPÉ DE AÇÕES */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', borderTop: '1px solid #f1f5f9', paddingTop: '0.85rem' }}>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => definirTurmaOperacional(t, false)}
                      style={{
                        background: isOperacionalAtual ? '#0f172a' : '#fff7ed',
                        color: isOperacionalAtual ? '#ffffff' : '#c2410c',
                        border: isOperacionalAtual ? 'none' : '1px solid #fdba74',
                        padding: '0.42rem 0.72rem',
                        borderRadius: '7px',
                        fontSize: '0.75rem',
                        fontWeight: '800',
                        cursor: 'pointer'
                      }}
                    >
                      {isOperacionalAtual ? '✓ Turma Ativa' : 'Usar na Operação'}
                    </button>

                    <button
                      type="button"
                      onClick={() => definirTurmaOperacional(t, true)}
                      style={{
                        background: '#f8fafc',
                        color: '#0f172a',
                        border: '1px solid #cbd5e1',
                        padding: '0.42rem 0.68rem',
                        borderRadius: '7px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                    >
                      War Room
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {t.tipo_evento === 'EXTERNO_EDUZZ' && (
                      <button
                        type="button"
                        disabled={sincronizandoEduzzId === t.id}
                        onClick={() => sincronizarEventoEduzz(t)}
                        style={{
                          background: '#6d28d9',
                          border: 'none',
                          color: '#ffffff',
                          padding: '0.4rem 0.65rem',
                          borderRadius: '7px',
                          fontSize: '0.75rem',
                          fontWeight: '800',
                          cursor: 'pointer'
                        }}
                      >
                        {sincronizandoEduzzId === t.id ? 'Sincronizando...' : '↻ Sincronizar API'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => abrirModalImportacao(t)}
                      style={{
                        background: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        color: '#1d4ed8',
                        padding: '0.4rem 0.65rem',
                        borderRadius: '7px',
                        fontSize: '0.75rem',
                        fontWeight: '800',
                        cursor: 'pointer'
                      }}
                    >
                      + Importar Base
                    </button>

                    <button
                      type="button"
                      onClick={() => abrirModalEdicao(t)}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        color: '#334155',
                        padding: '0.4rem 0.65rem',
                        borderRadius: '7px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                    >
                      Editar / Metas
                    </button>

                    <button
                      type="button"
                      onClick={() => excluirTurma(t)}
                      title="Excluir turma sem vínculos"
                      style={{
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        color: '#dc2626',
                        padding: '0.4rem 0.55rem',
                        borderRadius: '7px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center'
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '0.95rem' }}>delete</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL DE IMPORTACAO INTELIGENTE DE BASE (EXCEL / COLAR TABELA / CSV) */}
      {turmaImportacao && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}
          onClick={() => !importandoBase && setTurmaImportacao(null)}
        >
          <div
            style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '820px', maxHeight: '90vh', overflowY: 'auto', padding: '1.75rem', boxShadow: '0 25px 50px rgba(0, 0, 0, 0.3)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: '800', color: '#166534', background: '#dcfce7', padding: '0.2rem 0.55rem', borderRadius: '6px' }}>
                  CARGA IDEMPOTENTE • TURMA #{turmaImportacao.id}
                </span>
                <h3 style={{ margin: '0.4rem 0 0.15rem', fontSize: '1.25rem', fontWeight: '800', color: '#0f172a' }}>
                  Importar Base — {turmaImportacao.nome}
                </h3>
                <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                  Cole diretamente do Excel / Google Sheets (<strong>Ctrl+C → Ctrl+V</strong>) ou selecione um arquivo <strong>.csv / .tsv</strong>. Sócios do mesmo CNPJ são agrupados automaticamente.
                </div>
              </div>

              <button
                type="button"
                disabled={importandoBase}
                onClick={() => setTurmaImportacao(null)}
                style={{ background: 'transparent', border: 'none', fontSize: '1.15rem', fontWeight: '800', color: '#64748b', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: '700', color: '#334155' }}>
                Colar linhas da planilha (com cabeçalho):
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={baixarModeloEduzzCsv}
                  style={{
                    background: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    color: '#6d28d9',
                    padding: '0.38rem 0.75rem',
                    borderRadius: '8px',
                    fontSize: '0.78rem',
                    fontWeight: '800',
                    cursor: 'pointer'
                  }}
                >
                  Modelo Eduzz / Blinket CSV
                </button>

                <button
                  type="button"
                  onClick={baixarModeloCsv}
                  style={{
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    color: '#1d4ed8',
                    padding: '0.38rem 0.75rem',
                    borderRadius: '8px',
                    fontSize: '0.78rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  Modelo Padrão CSV
                </button>

                <label
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    color: '#0f172a',
                    padding: '0.38rem 0.75rem',
                    borderRadius: '8px',
                    fontSize: '0.78rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  Selecionar Planilha (.xlsx / .csv)
                  <input type="file" accept=".xlsx,.xls,.csv,.tsv,.txt" onChange={lerArquivoBase} style={{ display: 'none' }} />
                </label>
              </div>
            </div>

            <textarea
              rows={6}
              value={textoBaseImportacao}
              onChange={(e) => {
                setTextoBaseImportacao(e.target.value);
                setResultadoImportacao(null);
              }}
              placeholder={'Ex: Nome Completo\tEmpresa\tCNPJ\tWhatsApp\tE-mail\tFaturamento\tGIANTS\nJoão Silva\tEmpresa Exemplo Ltda\t12.345.678/0001-90\t(11) 99999-0000\tjoao@empresa.com\tR$ 5.000.000,00\tSim'}
              style={{
                width: '100%',
                padding: '0.75rem',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                fontFamily: 'monospace',
                fontSize: '0.8rem',
                boxSizing: 'border-box',
                background: '#f8fafc'
              }}
            />

            {/* RESUMO DA PRÉ-VISUALIZAÇÃO */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.6rem', marginTop: '0.95rem' }}>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '9px', padding: '0.65rem', textAlign: 'center' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: '900', color: '#0f172a' }}>{previaImportacao.resumo.validos}</div>
                <div style={{ fontSize: '0.68rem', fontWeight: '700', color: '#64748b' }}>Participantes Válidos</div>
              </div>
              <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '9px', padding: '0.65rem', textAlign: 'center' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: '900', color: '#ff5722' }}>{previaImportacao.resumo.empresasUnicas}</div>
                <div style={{ fontSize: '0.68rem', fontWeight: '700', color: '#9a3412' }}>Empresas / CNPJs</div>
              </div>
              <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '9px', padding: '0.65rem', textAlign: 'center' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: '900', color: '#0369a1' }}>{previaImportacao.resumo.sociosAgrupados}</div>
                <div style={{ fontSize: '0.68rem', fontWeight: '700', color: '#0369a1' }}>Sócios Agrupados</div>
              </div>
              <div style={{ background: '#fefce8', border: '1px solid #fde047', borderRadius: '9px', padding: '0.65rem', textAlign: 'center' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: '900', color: '#a16207' }}>{previaImportacao.resumo.giants}</div>
                <div style={{ fontSize: '0.68rem', fontWeight: '700', color: '#a16207' }}>Membros GIANTS</div>
              </div>
              <div style={{ background: previaImportacao.resumo.invalidos > 0 ? '#fef2f2' : '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '9px', padding: '0.65rem', textAlign: 'center' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: '900', color: previaImportacao.resumo.invalidos > 0 ? '#dc2626' : '#64748b' }}>
                  {previaImportacao.resumo.invalidos}
                </div>
                <div style={{ fontSize: '0.68rem', fontWeight: '700', color: '#64748b' }}>Linhas Ignoradas</div>
              </div>
            </div>

            {previaImportacao.registros.length > 0 && (
              <div style={{ marginTop: '0.95rem', border: '1px solid #e2e8f0', borderRadius: '10px', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', color: '#334155', textAlign: 'left' }}>
                      <th style={{ padding: '0.5rem 0.65rem' }}>Participante</th>
                      <th style={{ padding: '0.5rem 0.65rem' }}>Empresa</th>
                      <th style={{ padding: '0.5rem 0.65rem' }}>CNPJ</th>
                      <th style={{ padding: '0.5rem 0.65rem' }}>WhatsApp</th>
                      <th style={{ padding: '0.5rem 0.65rem' }}>GIANTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previaImportacao.registros.slice(0, 8).map((r) => (
                      <tr key={r.linha} style={{ borderTop: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.45rem 0.65rem', fontWeight: '700', color: '#0f172a' }}>{r.nome_participante}</td>
                        <td style={{ padding: '0.45rem 0.65rem', color: '#334155' }}>{r.empresa}</td>
                        <td style={{ padding: '0.45rem 0.65rem', fontFamily: 'monospace', color: '#475569' }}>{r.cnpj || '—'}</td>
                        <td style={{ padding: '0.45rem 0.65rem', color: '#475569' }}>{r.whatsapp || '—'}</td>
                        <td style={{ padding: '0.45rem 0.65rem', fontWeight: '800', color: r.membro_giants ? '#b45309' : '#94a3b8' }}>
                          {r.membro_giants ? 'SIM' : 'Não'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {previaImportacao.registros.length > 8 && (
                  <div style={{ padding: '0.4rem 0.65rem', fontSize: '0.72rem', color: '#64748b', background: '#f8fafc' }}>
                    Exibindo as 8 primeiras de {previaImportacao.registros.length} linhas válidas.
                  </div>
                )}
              </div>
            )}

            {resultadoImportacao && (
              <div style={{ marginTop: '0.9rem', background: '#dcfce7', border: '1px solid #86efac', color: '#166534', padding: '0.75rem 1rem', borderRadius: '10px', fontSize: '0.84rem', fontWeight: '700' }}>
                Carga concluída: <strong>{resultadoImportacao.inseridos}</strong> novo(s) inserido(s) e <strong>{resultadoImportacao.atualizados}</strong> atualizado(s) na turma #{turmaImportacao.id}.
              </div>
            )}

            {saudeSync.find((s) => s.job_name === 'importador_base_turma') && (() => {
              const st = saudeSync.find((s) => s.job_name === 'importador_base_turma');
              const isOk = st.status === 'ok';
              const dtFmt = st.ultima_execucao ? new Date(st.ultima_execucao).toLocaleString('pt-BR') : '—';
              return (
                <div style={{ marginTop: '0.85rem', padding: '0.55rem 0.85rem', borderRadius: '8px', background: isOk ? '#f8fafc' : '#fef2f2', border: `1px solid ${isOk ? '#e2e8f0' : '#fecaca'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem', color: '#475569', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <span>
                    Telemetria de Carga: <strong style={{ color: isOk ? '#15803d' : '#dc2626' }}>{String(st.status || '').toUpperCase()}</strong> • Última execução: <strong>{dtFmt}</strong>
                  </span>
                  <span>
                    Verificadas: <strong>{st.verificadas}</strong> • Atualizadas: <strong>{st.atualizadas}</strong>
                    {Number(st.falhas_consecutivas || 0) >= 2 && (
                      <strong style={{ color: '#dc2626', marginLeft: '0.5rem' }}>
                        (Alerta: {st.falhas_consecutivas} falhas consecutivas)
                      </strong>
                    )}
                  </span>
                </div>
              );
            })()}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.1rem', borderTop: '1px solid #f1f5f9', paddingTop: '1rem' }}>
              <button
                type="button"
                disabled={importandoBase}
                onClick={() => setTurmaImportacao(null)}
                style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '0.58rem 1rem', borderRadius: '8px', fontWeight: '700', cursor: 'pointer', color: '#475569' }}
              >
                Fechar
              </button>
              <button
                type="button"
                disabled={importandoBase || previaImportacao.registros.length === 0}
                onClick={confirmarImportacaoBase}
                style={{
                  background: previaImportacao.registros.length > 0 ? '#16a34a' : '#94a3b8',
                  color: '#fff',
                  border: 'none',
                  padding: '0.58rem 1.35rem',
                  borderRadius: '8px',
                  fontWeight: '800',
                  cursor: previaImportacao.registros.length > 0 ? 'pointer' : 'not-allowed'
                }}
              >
                {importandoBase ? 'Importando...' : `Importar ${previaImportacao.registros.length} Participante(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PUXAR EVENTOS DA API EDUZZ */}
      {modalEventosEduzz && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}
          onClick={() => !importandoEventosEduzz && setModalEventosEduzz(false)}
        >
          <div
            style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '780px', maxHeight: '88vh', overflowY: 'auto', padding: '1.75rem', boxShadow: '0 25px 50px rgba(0, 0, 0, 0.3)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: '800', color: '#6d28d9', background: '#f5f3ff', padding: '0.22rem 0.6rem', borderRadius: '6px' }}>
                  INTEGRAÇÃO API EDUZZ / BLINKET
                </span>
                <h3 style={{ margin: '0.4rem 0 0.15rem', fontSize: '1.25rem', fontWeight: '800', color: '#0f172a' }}>
                  Eventos Encontrados na Sua Conta Eduzz
                </h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                  Selecione os eventos que deseja criar como turmas externas e sincronizar participantes automaticamente.
                </p>
              </div>
              <button
                type="button"
                disabled={importandoEventosEduzz}
                onClick={() => setModalEventosEduzz(false)}
                style={{ background: 'transparent', border: 'none', fontSize: '1.15rem', fontWeight: '800', color: '#64748b', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {buscandoEventosEduzz ? (
              <div style={{ padding: '2.5rem', textAlign: 'center', color: '#6d28d9', fontWeight: '700' }}>
                Consultando eventos na API da Eduzz...
              </div>
            ) : listaEventosEduzz.length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', background: '#f8fafc', borderRadius: '10px', color: '#64748b', fontSize: '0.86rem' }}>
                Nenhum evento retornado pela API da Eduzz. Verifique se o token possui permissão de leitura de eventos/produtos.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => {
                        const all = {};
                        listaEventosEduzz.forEach((ev) => { all[ev.eduzz_evento_id] = true; });
                        setSelecionadosEduzz(all);
                      }}
                      style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '0.35rem 0.7rem', borderRadius: '7px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer' }}
                    >
                      Selecionar Todos ({listaEventosEduzz.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelecionadosEduzz({})}
                      style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '0.35rem 0.7rem', borderRadius: '7px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer' }}
                    >
                      Limpar Seleção
                    </button>
                  </div>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: '700', color: '#0f172a', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={sincronizarAlunosAoImportar}
                      onChange={(e) => setSincronizarAlunosAoImportar(e.target.checked)}
                    />
                    Já puxar todos os participantes de cada evento
                  </label>
                </div>

                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', maxHeight: '360px', overflowY: 'auto' }}>
                  {listaEventosEduzz.map((ev) => {
                    const checked = Boolean(selecionadosEduzz[ev.eduzz_evento_id]);
                    return (
                      <label
                        key={ev.eduzz_evento_id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                          padding: '0.75rem 1rem',
                          borderBottom: '1px solid #f1f5f9',
                          background: checked ? '#faf5ff' : '#fff',
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelecionadosEduzz((prev) => ({
                                ...prev,
                                [ev.eduzz_evento_id]: e.target.checked
                              }))
                            }
                          />
                          <div>
                            <div style={{ fontWeight: '800', color: '#0f172a', fontSize: '0.88rem' }}>
                              {ev.nome}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.15rem' }}>
                              ID Eduzz: <strong>{ev.eduzz_evento_id}</strong>
                              {ev.data_inicio && ` • Início: ${formatarDataBR(ev.data_inicio)}`}
                              {ev.total_inscritos > 0 && ` • ${ev.total_inscritos} inscrito(s)`}
                            </div>
                          </div>
                        </div>

                        <div>
                          {ev.ja_importado ? (
                            <span style={{ fontSize: '0.7rem', fontWeight: '800', color: '#166534', background: '#dcfce7', padding: '0.22rem 0.55rem', borderRadius: '6px' }}>
                              Já no Sistema (#{ev.turma_id})
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.7rem', fontWeight: '800', color: '#6d28d9', background: '#ede9fe', padding: '0.22rem 0.55rem', borderRadius: '6px' }}>
                              Novo Evento
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.15rem', borderTop: '1px solid #f1f5f9', paddingTop: '1rem' }}>
              <button
                type="button"
                disabled={importandoEventosEduzz}
                onClick={() => setModalEventosEduzz(false)}
                style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '0.58rem 1rem', borderRadius: '8px', fontWeight: '700', cursor: 'pointer', color: '#475569' }}
              >
                Fechar
              </button>
              <button
                type="button"
                disabled={importandoEventosEduzz || Object.values(selecionadosEduzz).filter(Boolean).length === 0}
                onClick={confirmarImportacaoEventosEduzz}
                style={{
                  background: Object.values(selecionadosEduzz).filter(Boolean).length > 0 ? '#6d28d9' : '#94a3b8',
                  color: '#fff',
                  border: 'none',
                  padding: '0.58rem 1.35rem',
                  borderRadius: '8px',
                  fontWeight: '800',
                  cursor: Object.values(selecionadosEduzz).filter(Boolean).length > 0 ? 'pointer' : 'not-allowed'
                }}
              >
                {importandoEventosEduzz
                  ? 'Importando Eventos e Alunos...'
                  : `Importar ${Object.values(selecionadosEduzz).filter(Boolean).length} Evento(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CRIAÇÃO / EDIÇÃO DA TURMA E METAS */}
      {modalAberto && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}
          onClick={() => setModalAberto(false)}
        >
          <div
            style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '540px', padding: '1.75rem', boxShadow: '0 25px 50px rgba(0, 0, 0, 0.25)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', color: '#0f172a' }}>
                  {editandoId ? `Configurar Turma #${editandoId}` : 'Nova Turma / Edição'}
                </h3>
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  Os dados de nome e data alimentam automaticamente o War Room e o Panorama PDF.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                style={{ background: 'transparent', border: 'none', fontSize: '1.1rem', fontWeight: '800', color: '#64748b', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={salvarTurma} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Código
                  </label>
                  <input
                    type="text"
                    value={form.codigo}
                    onChange={(e) => setForm({ ...form, codigo: e.target.value })}
                    placeholder="Ex: T-01491"
                    style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Status Operacional
                  </label>
                  <select
                    value={form.status_evento}
                    onChange={(e) => setForm({ ...form, status_evento: e.target.value })}
                    style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', background: '#fff', boxSizing: 'border-box' }}
                  >
                    <option value="AO_VIVO">● Ao Vivo (Ativa no Sistema)</option>
                    <option value="PREPARACAO">○ Em Preparação (Ativa)</option>
                    <option value="ENCERRADA">✕ Encerrada (Inativa / Histórico)</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                  Tipo do Evento *
                </label>
                <select
                  value={form.tipo_evento}
                  onChange={(e) => setForm({ ...form, tipo_evento: e.target.value })}
                  style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', background: '#fff', boxSizing: 'border-box' }}
                >
                  <option value="INTERNO">Turma Interna (Acelerador Empresarial / GIANTS)</option>
                  <option value="EXTERNO_EDUZZ">Evento Externo — Eduzz / Blinket (Lista de Ingressos)</option>
                </select>
              </div>

              {form.tipo_evento === 'EXTERNO_EDUZZ' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#1d4ed8', marginBottom: '0.3rem' }}>
                    ID do Evento / Produto na Eduzz (Blinket)
                  </label>
                  <input
                    type="text"
                    value={form.eduzz_evento_id}
                    onChange={(e) => setForm({ ...form, eduzz_evento_id: e.target.value })}
                    placeholder="Ex: 2458910"
                    style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1.5px solid #93c5fd', background: '#eff6ff', fontSize: '0.88rem', boxSizing: 'border-box' }}
                  />
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                  Nome Oficial do Evento / Turma *
                </label>
                <input
                  type="text"
                  required
                  value={form.nome}
                  onChange={(e) => setForm({ ...form, nome: e.target.value })}
                  placeholder="Ex: Acelerador Empresarial #86 I Presencial [Novembro]"
                  style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Data Início
                  </label>
                  <input
                    type="date"
                    value={form.data_inicio}
                    onChange={(e) => setForm({ ...form, data_inicio: e.target.value })}
                    style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Data Fim
                  </label>
                  <input
                    type="date"
                    value={form.data_fim}
                    onChange={(e) => setForm({ ...form, data_fim: e.target.value })}
                    style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Mesas no Salão
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    value={form.qtd_mesas}
                    onChange={(e) => setForm({ ...form, qtd_mesas: e.target.value })}
                    style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.86rem', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Meta Competência (R$)
                  </label>
                  <input
                    type="number"
                    step="100"
                    value={form.meta_competencia}
                    onChange={(e) => setForm({ ...form, meta_competencia: e.target.value })}
                    placeholder="Ex: 3500000"
                    style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#475569', marginBottom: '0.3rem' }}>
                    Meta Caixa (R$)
                  </label>
                  <input
                    type="number"
                    step="100"
                    value={form.meta_caixa}
                    onChange={(e) => setForm({ ...form, meta_caixa: e.target.value })}
                    placeholder="Ex: 600000"
                    style={{ width: '100%', padding: '0.58rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.6rem', borderTop: '1px solid #f1f5f9', paddingTop: '1rem' }}>
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '0.58rem 1rem', borderRadius: '8px', fontWeight: '700', cursor: 'pointer', color: '#475569' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  style={{ background: '#ff5722', color: '#fff', border: 'none', padding: '0.58rem 1.35rem', borderRadius: '8px', fontWeight: '800', cursor: 'pointer' }}
                >
                  {salvando ? 'Salvando...' : editandoId ? 'Salvar Alterações' : 'Criar Turma'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}



