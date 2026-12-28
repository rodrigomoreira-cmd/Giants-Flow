import { useRealtimeListener } from '../hooks/useRealtimeListener';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useTurma } from '../context/TurmaContext';
import { calcularRankingMomentos } from '../domain';
import { formatarEventoAoVivo, tempoRelativo } from '../components/NotificationBell';

const ROTAS_SISTEMA = {
  "companies": "/companies",
  "lunch": "/lunch",
  "interviews": "/interviews",
  "interviewEdit": "/interviews/:id/edit",
  "approvals": "/approvals",
  "warRoom": "/war-room",
  "cohorts": "/admin/cohorts"
};

const isMembroGiants = (emp) =>
  Boolean(emp?.membro_giants) || String(emp?.origem || '').toUpperCase().includes('GIAN');

const extrairCnpjEmpresa = (emp) => {
  const cnpjCol = String(emp?.cnpj || '').replace(/\D/g, '');
  if (cnpjCol.length === 14) {
    return cnpjCol.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  const docCol = String(emp?.cpf_cnpj || '').replace(/\D/g, '');
  if (docCol.length === 14) {
    return docCol.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  return '';
};

const normalizarChaveEmpresa = (emp) => {
  // Membro GIANTS: vínculo individual exclusivamente pelo ID da inscrição (conformidade LGPD, sem CPF)
  if (isMembroGiants(emp)) {
    return `giants:id:${emp.id}`;
  }

  // AE e PAC: vínculo agrupado por CNPJ da empresa (pessoa jurídica)
  const cnpjDigits = extrairCnpjEmpresa(emp).replace(/\D/g, '');
  if (cnpjDigits.length === 14) return `cnpj:${cnpjDigits}`;

  const empNorm = String(emp.empresa || emp.razao_social || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (empNorm && !['empresa sga', 'sem empresa', 'empresa não informada', 'empresa nao informada'].includes(empNorm)) {
    return `emp:${empNorm}`;
  }
  return `id:${emp.id}`;
};

const isCadastradoGiants = (p) =>
  Boolean(p.membro_giants) || String(p.origem || '').trim().toUpperCase() === 'GIANTS';

export default function Home() {
  const navigate = useNavigate();
  const { turmaSelecionada, turmaAtual, turmaEncerrada, isAdmin } = useTurma();
  const papelUsuario = (() => {
    try {
      const s = JSON.parse(localStorage.getItem('sessao_operador') || '{}');
      return String(s?.usuario?.papel || s?.papel || '').toUpperCase();
    } catch (_) {
      return '';
    }
  })();
  const isFinanceiro = papelUsuario === 'FINANCEIRO';

  const [clientes, setClientes] = useState([]);
  const [mesas, setMesas] = useState([]);
  const [propostas, setPropostas] = useState([]);
  const [feedAoVivo, setFeedAoVivo] = useState([]);
  const [resumoAlcada, setResumoAlcada] = useState({ pendentes_comercial: 0, pendentes_financeiro: 0 });
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [buscaRapida, setBuscaRapida] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [atualizadoEm, setAtualizadoEm] = useState(null);
  const [abaRadarEsquerda, setAbaRadarEsquerda] = useState('aguardando'); // 'aguardando' | 'em_mesa' | 'followup'
  const [feedExpandido, setFeedExpandido] = useState(false);

  const carregarCockpit = useCallback(async (silencioso = false) => {
    try {
      if (!silencioso) setCarregando(true);
      setErro('');
      const tId = turmaSelecionada || localStorage.getItem('turma_ativa_id') || '1491';

      const [cliRes, auxRes, propRes, notifRes] = await Promise.all([
        api.get(`/clientes?turmaId=${tId}`),
        api.get(`/auxiliares?turmaId=${tId}`).catch(() => ({ mesas: [] })),
        api.get(`/financeiro/propostas?turmaId=${tId}`).catch(() => []),
        api.get(`/notificacoes?turmaId=${tId}`).catch(() => ({ eventos: [], resumo: {} }))
      ]);

      setClientes(Array.isArray(cliRes) ? cliRes : cliRes?.clientes || []);
      setMesas(Array.isArray(auxRes?.mesas) ? auxRes.mesas : []);
      setPropostas(Array.isArray(propRes) ? propRes : propRes?.propostas || []);
      setFeedAoVivo(Array.isArray(notifRes?.eventos) ? notifRes.eventos : []);
      if (notifRes?.resumo) setResumoAlcada(notifRes.resumo);
      setAtualizadoEm(new Date());
    } catch (err) {
      setErro(err.message || 'Erro ao carregar indicadores operacionais.');
    } finally {
      if (!silencioso) setCarregando(false);
    }
  }, [turmaSelecionada]);

  useEffect(() => {
    if (turmaSelecionada) {
      carregarCockpit(false);
    }
  }, [turmaSelecionada, carregarCockpit]);

  useEffect(() => {
    if (!autoRefresh || !turmaSelecionada) return;
    const timer = setInterval(() => carregarCockpit(true), 15000);
    return () => clearInterval(timer);
  }, [autoRefresh, turmaSelecionada, carregarCockpit]);

  useRealtimeListener(['fichas', 'propostas', 'mesas', 'turmas'], () => carregarCockpit(true));

  const abrirFichaEmpresa = (idFicha) => {
    if (isFinanceiro) {
      navigate(ROTAS_SISTEMA.companies);
      return;
    }
    if (ROTAS_SISTEMA.interviewEdit && ROTAS_SISTEMA.interviewEdit.includes(':id')) {
      navigate(ROTAS_SISTEMA.interviewEdit.replace(':id', String(idFicha)));
    } else {
      navigate(ROTAS_SISTEMA.companies);
    }
  };

  // Consolidação operacional por Empresa (CNPJ) da turma selecionada
  const resumoSalao = useMemo(() => {
    const gruposMap = new Map();
    let giantsPresentes = 0;

    for (const c of clientes) {
      if (isCadastradoGiants(c)) {
        giantsPresentes += 1;
        continue;
      }

      const chave = normalizarChaveEmpresa(c);
      if (!gruposMap.has(chave)) {
        gruposMap.set(chave, {
          chave,
          idPrincipal: c.id,
          empresa: c.empresa || 'Empresa sem nome',
          cnpj: extrairCnpjEmpresa(c),
          titular: c.nome_participante || c.nome || 'Participante',
          membros: [],
          almocoPago: false,
          cortesia: false,
          mesaAlocada: null,
          fechada: false,
          etapaFunil: c.etapa_funil || 'novo',
          statusAprovacao: c.status_aprovacao || '',
          updatedAt: c.updated_at || null
        });
      }

      const g = gruposMap.get(chave);
      g.membros.push(c);
      if (Boolean(c.almoco_pago) || Number(c.valor_almoco || 0) > 0) g.almocoPago = true;
      if (Boolean(c.cortesia_almoco)) g.cortesia = true;
      if (c.mesa_alocada !== null && c.mesa_alocada !== undefined) g.mesaAlocada = c.mesa_alocada;
      if (
        Boolean(c.ficha_fechada) ||
        ['aprovada', 'aprovado', 'aprovada_com_ressalva'].includes(
          String(c.status_aprovacao || '').toLowerCase()
        ) ||
        ['aguardando_aprovacao', 'fechamento', 'concluido', 'reprovado', 'decisao_futura', 'nao_fechou'].includes(
          String(c.etapa_funil || '').toLowerCase()
        )
      ) {
        g.fechada = true;
      }
      if (c.status_aprovacao) g.statusAprovacao = c.status_aprovacao;
      if (c.updated_at && (!g.updatedAt || new Date(c.updated_at) > new Date(g.updatedAt))) {
        g.updatedAt = c.updated_at;
      }
    }

    const empresasElegiveis = Array.from(gruposMap.values());
    const fichasPreenchidas = empresasElegiveis.filter((e) => e.almocoPago || e.cortesia);
    const fichasConcluidasQtd = fichasPreenchidas.filter((e) => e.fechada).length;
    const aguardandoMesa = fichasPreenchidas.filter((e) => !e.fechada && e.mesaAlocada === null);
    const emAtendimentoMesa = empresasElegiveis
      .filter((e) => !e.fechada && e.mesaAlocada !== null)
      .sort((a, b) => Number(a.mesaAlocada || 0) - Number(b.mesaAlocada || 0));
    const decisaoFutura = empresasElegiveis.filter(
      (e) => String(e.etapaFunil || '').toLowerCase() === 'decisao_futura'
    );

    const mesasOcupadas = mesas.filter((m) => Number(m.ocupantes || 0) > 0).length;
    const assentosOcupados = mesas.reduce((acc, m) => acc + Number(m.ocupantes || 0), 0);

    const propPendentes = propostas.filter(
      (p) => !p.status_aprovacao || String(p.status_aprovacao).toLowerCase() === 'pendente'
    );
    const propAlertas = propostas.filter((p) =>
      ['recusada', 'recusado', 'negado', 'aprovada_com_ressalva'].includes(
        String(p.status_aprovacao || '').toLowerCase()
      )
    );

    const ultimasMovimentacoes = [...empresasElegiveis]
      .filter((e) => e.almocoPago || e.cortesia || e.fechada || e.mesaAlocada !== null)
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
      .slice(0, 7);

    // Contagem de preenchimento de fichas por Momento da Aplicação (por empresa/CNPJ)
    const contagemMomentos = {
      Coffee: 0,
      'Almoço': 0,
      Janta: 0,
      'Outro Momento': 0
    };
    let semMomentoQtd = 0;

    for (const g of empresasElegiveis) {
      const membroComMomento = g.membros.find((m) => String(m.momento_aplicacao || '').trim() !== '');
      const rawMom = membroComMomento ? String(membroComMomento.momento_aplicacao || '').trim() : '';
      if (!rawMom) {
        semMomentoQtd += 1;
      } else if (rawMom === 'Coffee') {
        contagemMomentos.Coffee += 1;
      } else if (rawMom === 'Almoço' || rawMom === 'Almoco') {
        contagemMomentos['Almoço'] += 1;
      } else if (rawMom === 'Janta' || rawMom === 'Jantar') {
        contagemMomentos.Janta += 1;
      } else {
        contagemMomentos['Outro Momento'] += 1;
      }
    }

    const totalClassificadasMomento = Object.values(contagemMomentos).reduce((acc, v) => acc + v, 0);
    const maiorQtdMomento = Math.max(...Object.values(contagemMomentos), 0);

    const rankingMomentos = [
      { chave: 'Coffee', titulo: 'Coffee', icone: '☕', cor: '#b45309', bg: '#fef3c7', barra: '#f59e0b' },
      { chave: 'Almoço', titulo: 'Almoço', icone: '🍽️', cor: '#c2410c', bg: '#ffedd5', barra: '#ff5722' },
      { chave: 'Janta', titulo: 'Janta', icone: '🌙', cor: '#4338ca', bg: '#e0e7ff', barra: '#6366f1' },
      { chave: 'Outro Momento', titulo: 'Outro Momento', icone: '✨', cor: '#0f766e', bg: '#ccfbf1', barra: '#14b8a6' }
    ]
      .map((cat) => {
        const qtd = contagemMomentos[cat.chave] || 0;
        const pct = totalClassificadasMomento > 0 ? Math.round((qtd / totalClassificadasMomento) * 100) : 0;
        return {
          ...cat,
          qtd,
          pct,
          lider: maiorQtdMomento > 0 && qtd === maiorQtdMomento
        };
      })
      .sort((a, b) => b.qtd - a.qtd);

    return {
      totalAlunosLinhas: clientes.length,
      rankingMomentos,
      totalClassificadasMomento,
      semMomentoQtd,
      giantsPresentes,
      totalEmpresasElegiveis: empresasElegiveis.length,
      fichasPreenchidasQtd: fichasPreenchidas.length,
      fichasConcluidasQtd,
      aguardandoMesa,
      emAtendimentoMesa,
      decisaoFutura,
      emAtendimentoMesaQtd: emAtendimentoMesa.length,
      mesasTotal: mesas.length,
      mesasOcupadas,
      assentosOcupados,
      propPendentesQtd: propPendentes.length,
      propAlertas,
      empresasElegiveis,
      ultimasMovimentacoes
    };
  }, [clientes, mesas, propostas]);

  // Busca global instantânea por empresa, CNPJ ou participante
  const resultadosBusca = useMemo(() => {
    const q = buscaRapida.trim().toLowerCase();
    if (!q) return [];
    const qDigits = q.replace(/\D/g, '');

    return resumoSalao.empresasElegiveis
      .filter((g) => {
        const matchEmp = String(g.empresa || '').toLowerCase().includes(q);
        const matchCnpj = qDigits.length >= 3 && String(g.cnpj || '').replace(/\D/g, '').includes(qDigits);
        const matchMembro = g.membros.some((m) =>
          String(m.nome_participante || m.nome || '').toLowerCase().includes(q)
        );
        return matchEmp || matchCnpj || matchMembro;
      })
      .slice(0, 8);
  }, [buscaRapida, resumoSalao.empresasElegiveis]);

  const atalhosBase = [
    {
      titulo: 'Base de Empresas',
      subtitulo: isFinanceiro
        ? 'Consulta de empresas, sócios, status de almoço e CNPJ'
        : 'Check-in de almoço (R$ 1.000 / Cortesia) e status por CNPJ',
      icone: 'domain',
      cor: '#E03E1A',
      rota: ROTAS_SISTEMA.companies,
      badge: `${resumoSalao.fichasPreenchidasQtd} liberadas`
    },
    ...(!isFinanceiro
      ? [
          {
            titulo: 'Salão & Mesas',
            subtitulo: 'Alocar casais/sócios nas mesas e acompanhar ocupação ao vivo',
            icone: 'table_restaurant',
            cor: '#141413',
            rota: ROTAS_SISTEMA.lunch,
            badge: `${resumoSalao.aguardandoMesa.length} aguardando`
          },
          {
            titulo: 'Entrevistas & Fechamento',
            subtitulo: 'Conduzir negociação comercial, cashback e emissão de proposta',
            icone: 'assignment',
            cor: '#C97A10',
            rota: ROTAS_SISTEMA.interviews,
            badge: `${resumoSalao.emAtendimentoMesaQtd} em mesa`
          }
        ]
      : []),
    {
      titulo: 'Aprovações (Financeiro)',
      subtitulo: 'Análise de crédito/Serasa, aprovação de contratos e Excel / CSV',
      icone: 'verified',
      cor: '#1A5E42',
      rota: ROTAS_SISTEMA.approvals,
      badge: `${resumoSalao.propPendentesQtd} pendente(s)`
    },
    ...(isFinanceiro || isAdmin
      ? [
          {
            titulo: 'Cashback por Empresa',
            subtitulo: 'Consulta de créditos de almoço, upgrade 90%/100% e abatimentos',
            icone: 'savings',
            cor: '#1A5E42',
            rota: '/cashback',
            badge: 'Consulta CNPJ'
          }
        ]
      : []),
    {
      titulo: 'War Room Executivo',
      subtitulo: 'Placar Caixa vs. Competência, GIANTS/PAC e Panorama PDF',
      icone: 'monitoring',
      cor: '#141413',
      rota: ROTAS_SISTEMA.warRoom,
      badge: 'Tempo real'
    }
  ];

  if (isAdmin) {
    atalhosBase.push({
      titulo: 'Turmas & Eventos',
      subtitulo: 'Ativar/encerrar edições, configurar metas e mesas do salão',
      icone: 'event_available',
      cor: '#8C877C',
      rota: ROTAS_SISTEMA.cohorts,
      badge: 'Administração'
    });
  }

  const atalhosRapidos = atalhosBase.map((c, idx) => ({
    ...c,
    codigo: String(idx + 1).padStart(2, '0')
  }));

  const totalElegiveis = Number(resumoSalao.totalEmpresasElegiveis || 0);
  const pctLiberadas = totalElegiveis > 0
    ? Math.min(100, Math.round((resumoSalao.fichasPreenchidasQtd / totalElegiveis) * 100))
    : 0;
  const pctFunil = (qtd) => (totalElegiveis > 0 ? Math.min(100, Math.round((Number(qtd || 0) / totalElegiveis) * 100)) : 0);

  const etapasFunil = [
    { idx: '01', label: 'Empresas Elegíveis', qtd: totalElegiveis, cor: '#F3F2EE', gargalo: false },
    { idx: '02', label: 'Almoço Liberado', qtd: resumoSalao.fichasPreenchidasQtd, cor: '#F3F2EE', gargalo: false },
    { idx: '03', label: 'Fila Sem Mesa', qtd: resumoSalao.aguardandoMesa.length, cor: '#E03E1A', gargalo: resumoSalao.aguardandoMesa.length > 0 },
    { idx: '04', label: 'Em Mesa Agora', qtd: resumoSalao.emAtendimentoMesaQtd, cor: '#F3F2EE', gargalo: false },
    { idx: '05', label: 'Fichas Concluídas', qtd: resumoSalao.fichasConcluidasQtd, cor: '#1A5E42', gargalo: false }
  ];

  return (
    <div className="v-split" style={{ flex: '1 0 auto' }}>
      {/* COLUNA ESQUERDA (68% PAPEL #F3F2EE) */}
      <section className="v-split-paper" style={{ padding: '1.5rem 1.75rem', display: 'flex', flexDirection: 'column', gap: '1.4rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap', paddingBottom: '1.1rem', borderBottom: '1px solid #141413' }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
              <span
                className="v-stage"
                style={{
                  padding: '0.18rem 0.5rem',
                  border: `1px solid ${turmaEncerrada ? '#C97A10' : '#1A5E42'}`,
                  background: turmaEncerrada ? '#FDF5E6' : '#EBF2EE',
                  color: turmaEncerrada ? '#8A5208' : '#134430',
                  fontSize: '10.5px'
                }}
              >
                <span className="v-stage-dot" style={{ background: turmaEncerrada ? '#C97A10' : '#1A5E42' }} />
                {turmaEncerrada ? 'Turma Encerrada (Consulta)' : 'Operação Ao Vivo'}
              </span>
              {turmaAtual?.codigo && (
                <span className="v-label-mono" style={{ fontSize: '10.5px' }}>
                  {turmaAtual.codigo} &middot; ID #{turmaAtual.id}
                </span>
              )}
              {atualizadoEm && (
                <span className="v-label-mono" style={{ fontSize: '10.5px' }}>
                  Sincronizado {atualizadoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              )}
            </div>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.45rem, 2.2vw, 1.95rem)', fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.1, color: '#141413', margin: 0 }}>
              {turmaAtual?.nome || 'Cockpit Operacional do Evento'}
            </h1>
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#5F5C55', margin: '0.45rem 0 0', fontVariantNumeric: 'tabular-nums' }}>
              {resumoSalao.totalAlunosLinhas} inscritos &middot; {totalElegiveis} empresas elegíveis &middot; {resumoSalao.giantsPresentes} membros GIANTS
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className="v-btn-secondary"
              style={{ borderColor: autoRefresh ? '#141413' : '#D4D0C7', background: autoRefresh ? '#E9E6DD' : '#FAF9F5' }}
            >
              <span className="v-stage-dot" style={{ background: autoRefresh ? '#1A5E42' : '#8C877C' }} />
              {autoRefresh ? 'Auto-sync 15s' : 'Pausado'}
            </button>
            <button type="button" onClick={() => carregarCockpit(false)} className="v-btn-primary">
              <span className="material-symbols-outlined" style={{ fontSize: '0.95rem' }}>refresh</span>
              Atualizar
            </button>
          </div>
        </div>

        {/* Busca rápida */}
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', background: '#FAF9F5', border: '1px solid #141413', padding: '0.6rem 0.85rem' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '1.15rem', color: '#E03E1A', flexShrink: 0 }}>search</span>
            <input
              type="text"
              className="palette-search-input"
              value={buscaRapida}
              onChange={(e) => setBuscaRapida(e.target.value)}
              placeholder="Busca rápida na turma: empresa, CNPJ ou nome do participante..."
              style={{ flex: 1, border: 'none', background: 'transparent', color: '#141413', fontSize: '0.9rem', fontWeight: 500, outline: 'none' }}
            />
            {buscaRapida && (
              <button
                type="button"
                onClick={() => setBuscaRapida('')}
                aria-label="Limpar busca"
                style={{ background: '#F3F2EE', border: '1px solid #141413', color: '#141413', width: '24px', height: '24px', cursor: 'pointer', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 600 }}
              >
                &times;
              </button>
            )}
          </div>

          {buscaRapida.trim().length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30, background: '#FAF9F5', border: '1px solid #141413', borderTop: 'none', maxHeight: '320px', overflowY: 'auto' }}>
              {resultadosBusca.length === 0 ? (
                <div style={{ padding: '1rem', fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#5F5C55' }}>
                  Nenhuma empresa ou participante encontrado para "{buscaRapida}" nesta turma.
                </div>
              ) : (
                resultadosBusca.map((item) => (
                  <div key={item.chave} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.75rem 0.9rem', borderBottom: '1px solid #D4D0C7' }}>
                    <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#141413' }}>
                        {item.empresa}{' '}
                        {item.cnpj && (
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 400, color: '#5F5C55' }}>({item.cnpj})</span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: '#5F5C55', marginTop: '2px' }}>
                        {item.membros.map((m) => m.nome_participante || m.nome).join(' · ')}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <span
                        className="v-stage"
                        style={{
                          padding: '0.18rem 0.45rem',
                          border: `1px solid ${item.almocoPago ? '#1A5E42' : item.cortesia ? '#C97A10' : '#D4D0C7'}`,
                          background: item.almocoPago ? '#EBF2EE' : item.cortesia ? '#FDF5E6' : '#F3F2EE',
                          fontSize: '10px'
                        }}
                      >
                        <span className="v-stage-dot" style={{ background: item.almocoPago ? '#1A5E42' : item.cortesia ? '#C97A10' : '#8C877C' }} />
                        {item.almocoPago ? 'Almoço Pago' : item.cortesia ? 'Cortesia' : 'Pendente'}
                      </span>
                      {item.mesaAlocada !== null && (
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10.5px', fontWeight: 600, padding: '0.18rem 0.45rem', border: '1px solid #141413', background: '#E9E6DD', color: '#141413' }}>
                          Mesa {item.mesaAlocada}
                        </span>
                      )}
                      {item.fechada && (
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600, padding: '0.18rem 0.45rem', border: '1px solid #5F5C55', color: '#5F5C55', textTransform: 'uppercase' }}>
                          Encerrada
                        </span>
                      )}
                      <button type="button" onClick={() => abrirFichaEmpresa(item.idPrincipal)} className="v-btn-secondary" style={{ padding: '0.32rem 0.65rem', fontSize: '10.5px' }}>
                        Abrir Ficha
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Alerta de alçada comercial */}
        {!isFinanceiro && Number(resumoAlcada.pendentes_comercial || 0) > 0 && (
          <div
            onClick={() => navigate(ROTAS_SISTEMA.approvals)}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', background: '#FBEAE6', border: '1px solid #E03E1A', borderLeft: '4px solid #E03E1A', padding: '0.85rem 1rem', cursor: 'pointer' }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', minWidth: 0, flex: '1 1 260px' }}>
              <span className="material-symbols-outlined" style={{ color: '#E03E1A', fontSize: '1.2rem', marginTop: '1px' }}>gavel</span>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#141413' }}>
                  {resumoAlcada.pendentes_comercial} proposta(s) aguardando alçada comercial do gestor
                </div>
                <div style={{ fontSize: '12px', color: '#5F5C55', marginTop: '2px' }}>
                  Exceção de desconto, entrada abaixo de 1 parcela ou condição especial antes do Financeiro.
                </div>
              </div>
            </div>
            <span className="v-btn-primary" style={{ padding: '0.38rem 0.72rem', fontSize: '10.5px' }}>Analisar &rarr;</span>
          </div>
        )}

        {erro && (
          <div style={{ background: '#FBE9E7', border: '1px solid #C8281E', borderLeft: '4px solid #C8281E', color: '#9E1F17', padding: '0.75rem 0.95rem', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>
            {erro}
          </div>
        )}

        {/* KPI Hero + 3 KPIs secundários */}
        <div style={{ border: '1px solid #141413', background: '#FAF9F5' }}>
          <div onClick={() => navigate(ROTAS_SISTEMA.companies)} style={{ padding: '1.35rem 1.4rem', borderBottom: '1px solid #141413', cursor: 'pointer' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.65rem' }}>
              <span className="v-label-mono"><span style={{ color: '#E03E1A' }}>01 /</span> Fichas Preenchidas (Almoço)</span>
              <span className="v-label-mono tabular-nums" style={{ color: '#141413', fontWeight: 600 }}>
                {carregando ? '...' : `${pctLiberadas}% da base`}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.55rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
              <span className="v-kpi-hero" style={{ color: '#141413' }}>{carregando ? '—' : resumoSalao.fichasPreenchidasQtd}</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '16px', color: '#5F5C55', fontVariantNumeric: 'tabular-nums' }}>/ {totalElegiveis} empresas</span>
            </div>
            <div className="v-progress-track" style={{ marginBottom: '0.6rem' }}>
              <div className="v-progress-fill" style={{ width: `${pctLiberadas}%` }} />
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#5F5C55', fontVariantNumeric: 'tabular-nums' }}>
              {resumoSalao.fichasPreenchidasQtd > 0
                ? `${resumoSalao.fichasConcluidasQtd} concluída(s) · ${resumoSalao.emAtendimentoMesaQtd} em mesa · exclui GIANTS`
                : 'Almoço pago ou cortesia (exclui membros GIANTS)'}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '1px', background: '#D4D0C7' }}>
            <div onClick={() => navigate(isFinanceiro ? ROTAS_SISTEMA.companies : ROTAS_SISTEMA.lunch)} style={{ background: '#FAF9F5', padding: '1.05rem 1.2rem', cursor: 'pointer' }}>
              <div className="v-label-mono" style={{ marginBottom: '0.45rem' }}><span style={{ color: '#E03E1A' }}>02 /</span> Fila Sem Mesa</div>
              <div className="v-kpi" style={{ color: resumoSalao.aguardandoMesa.length > 0 ? '#E03E1A' : '#141413', marginBottom: '0.35rem' }}>
                {carregando ? '—' : resumoSalao.aguardandoMesa.length}
              </div>
              <div style={{ fontSize: '11.5px', color: '#5F5C55' }}>Liberados aguardando alocação</div>
            </div>

            <div onClick={() => navigate(isFinanceiro ? ROTAS_SISTEMA.companies : ROTAS_SISTEMA.lunch)} style={{ background: '#FAF9F5', padding: '1.05rem 1.2rem', cursor: 'pointer' }}>
              <div className="v-label-mono" style={{ marginBottom: '0.45rem' }}><span style={{ color: '#5F5C55' }}>03 /</span> Ocupação Mesas</div>
              <div className="v-kpi" style={{ color: '#141413', marginBottom: '0.35rem' }}>
                {carregando ? '—' : resumoSalao.mesasOcupadas}
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 500, color: '#5F5C55' }}> / {resumoSalao.mesasTotal}</span>
              </div>
              <div style={{ fontSize: '11.5px', color: '#5F5C55', fontVariantNumeric: 'tabular-nums' }}>{resumoSalao.assentosOcupados} participante(s) sentado(s)</div>
            </div>

            <div onClick={() => navigate(ROTAS_SISTEMA.approvals)} style={{ background: '#FAF9F5', padding: '1.05rem 1.2rem', cursor: 'pointer' }}>
              <div className="v-label-mono" style={{ marginBottom: '0.45rem' }}><span style={{ color: '#1A5E42' }}>04 /</span> Fila Financeiro</div>
              <div className="v-kpi" style={{ color: resumoSalao.propAlertas.length > 0 ? '#E03E1A' : '#141413', marginBottom: '0.35rem' }}>
                {carregando ? '—' : resumoSalao.propPendentesQtd}
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', fontWeight: 500, color: '#5F5C55' }}> em análise</span>
              </div>
              <div style={{ fontSize: '11.5px', color: resumoSalao.propAlertas.length > 0 ? '#C8281E' : '#5F5C55' }}>
                {resumoSalao.propAlertas.length > 0 ? `${resumoSalao.propAlertas.length} recusada(s) / ressalva` : 'Sem pendência crítica de crédito'}
              </div>
            </div>
          </div>
        </div>

        {/* Acesso rápido */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
            <h2 className="v-label-mono" style={{ margin: 0, color: '#141413', fontWeight: 600 }}>
              <span style={{ color: '#E03E1A' }}>//</span> Acesso Rápido por Frente de Operação
            </h2>
            <span className="v-label-mono" style={{ fontSize: '10px' }}>{atalhosRapidos.length} módulos</span>
          </div>
          <div className="v-quick-grid" style={{ gap: '1px', background: '#D4D0C7', border: '1px solid #D4D0C7' }}>
            {atalhosRapidos.map((card) => (
              <button
                key={card.titulo}
                type="button"
                onClick={() => navigate(card.rota)}
                style={{ background: '#FAF9F5', border: 'none', padding: '0.95rem 1rem', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.7rem' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span style={{ width: '26px', height: '26px', background: '#F3F2EE', border: '1px solid #D4D0C7', borderLeft: `3px solid ${card.cor}`, color: '#141413', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      <span className="material-symbols-outlined" style={{ fontSize: '1rem' }}>{card.icone}</span>
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#5F5C55', letterSpacing: '0.08em' }}>{card.codigo}</span>
                  </div>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '0.16rem 0.42rem', background: '#F3F2EE', border: '1px solid #D4D0C7', color: '#141413', fontVariantNumeric: 'tabular-nums' }}>
                    {card.badge}
                  </span>
                </div>
                <div>
                  <div className="v-card-title" style={{ marginBottom: '0.2rem' }}>{card.titulo}</div>
                  <div style={{ fontSize: '12px', color: '#5F5C55', lineHeight: 1.38 }}>{card.subtitulo}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Radar do Salão & Atendimentos (Ledger) */}
        <div style={{ border: '1px solid #141413', background: '#FAF9F5' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.85rem 1.05rem', borderBottom: '1px solid #D4D0C7', background: '#F3F2EE' }}>
            <h3 className="v-label-mono" style={{ margin: 0, color: '#141413', fontWeight: 600 }}>
              <span style={{ color: '#E03E1A' }}>//</span> Radar do Salão & Atendimentos
            </h3>
            <button type="button" onClick={() => navigate(isFinanceiro ? ROTAS_SISTEMA.companies : ROTAS_SISTEMA.lunch)} className="v-btn-secondary" style={{ padding: '0.32rem 0.65rem', fontSize: '10.5px' }}>
              Ir para Salão &rarr;
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: '1px solid #141413', background: '#FAF9F5' }}>
            {[
              { id: 'aguardando', label: 'Aguardando Mesa', count: resumoSalao.aguardandoMesa.length, cor: '#E03E1A' },
              { id: 'em_mesa', label: 'Em Mesa', count: resumoSalao.emAtendimentoMesa.length, cor: '#1A5E42' },
              { id: 'followup', label: 'Follow-up', count: resumoSalao.decisaoFutura.length, cor: '#C97A10' }
            ].map((aba) => {
              const ativa = abaRadarEsquerda === aba.id;
              return (
                <button
                  key={aba.id}
                  type="button"
                  onClick={() => setAbaRadarEsquerda(aba.id)}
                  style={{
                    flex: '1 1 140px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    padding: '0.7rem 0.85rem',
                    border: 'none',
                    borderRight: '1px solid #D4D0C7',
                    borderBottom: ativa ? `3px solid ${aba.cor}` : '3px solid transparent',
                    background: ativa ? '#E9E6DD' : 'transparent',
                    color: '#141413',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11px',
                    fontWeight: ativa ? 600 : 500,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    cursor: 'pointer'
                  }}
                >
                  <span className="v-stage-dot" style={{ background: aba.cor }} />
                  <span>{aba.label}</span>
                  <span style={{ color: ativa ? '#141413' : '#5F5C55', fontVariantNumeric: 'tabular-nums' }}>({aba.count})</span>
                </button>
              );
            })}
          </div>

          {abaRadarEsquerda === 'aguardando' && (
            resumoSalao.aguardandoMesa.length === 0 ? (
              <div style={{ padding: '2rem 1.25rem', textAlign: 'center' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '1.8rem', color: '#8C877C' }}>event_seat</span>
                <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#141413', marginTop: '0.4rem' }}>Nenhuma empresa liberada aguardando mesa no momento.</div>
                <div style={{ fontSize: '12px', color: '#5F5C55', margin: '0.25rem 0 1rem' }}>Libere o almoço de novas empresas na Base de Empresas para enviar à fila do salão.</div>
                <button type="button" onClick={() => navigate(ROTAS_SISTEMA.companies)} className="v-btn-secondary">Validar Almoço em Empresas &rarr;</button>
              </div>
            ) : (
              <div>
                {resumoSalao.aguardandoMesa.slice(0, 7).map((item) => (
                  <div key={item.chave} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.75rem 1.05rem', borderBottom: '1px solid #D4D0C7' }}>
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#141413' }}>{item.empresa}</div>
                      <div style={{ fontSize: '12px', color: '#5F5C55', marginTop: '2px' }}>{item.titular} {item.membros.length > 1 ? `(+ ${item.membros.length - 1} sócio)` : ''}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      <span className="v-stage" style={{ fontSize: '10.5px' }}>
                        <span className="v-stage-dot" style={{ background: item.almocoPago ? '#1A5E42' : '#C97A10' }} />
                        {item.almocoPago ? 'Pago' : 'Cortesia'}
                      </span>
                      <button type="button" onClick={() => navigate(isFinanceiro ? ROTAS_SISTEMA.companies : `${ROTAS_SISTEMA.lunch}?alocarId=${item.idPrincipal}`)} className="v-btn-primary" style={{ padding: '0.32rem 0.72rem', fontSize: '10.5px' }}>
                        Alocar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {abaRadarEsquerda === 'em_mesa' && (
            resumoSalao.emAtendimentoMesa.length === 0 ? (
              <div style={{ padding: '1.75rem 1.25rem', fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#5F5C55', textAlign: 'center' }}>Nenhuma empresa sentada nas mesas neste momento.</div>
            ) : (
              <div>
                {resumoSalao.emAtendimentoMesa.slice(0, 8).map((item) => (
                  <div key={item.chave} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.75rem 1.05rem', borderBottom: '1px solid #D4D0C7' }}>
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#141413' }}>{item.empresa}</div>
                      <div style={{ fontSize: '12px', color: '#5F5C55', marginTop: '2px' }}>{item.titular} {item.membros.length > 1 ? `(+ ${item.membros.length - 1} sócio)` : ''}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10.5px', fontWeight: 600, padding: '0.2rem 0.48rem', background: '#E9E6DD', border: '1px solid #141413', color: '#141413', fontVariantNumeric: 'tabular-nums' }}>
                        Mesa {item.mesaAlocada}
                      </span>
                      <button type="button" onClick={() => abrirFichaEmpresa(item.idPrincipal)} className="v-btn-secondary" style={{ padding: '0.32rem 0.72rem', fontSize: '10.5px' }}>Ficha</button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {abaRadarEsquerda === 'followup' && (
            resumoSalao.decisaoFutura.length === 0 ? (
              <div style={{ padding: '1.75rem 1.25rem', fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#5F5C55', textAlign: 'center' }}>Nenhuma empresa marcada como Decisão Futura / Follow-up nesta turma.</div>
            ) : (
              <div>
                {resumoSalao.decisaoFutura.slice(0, 8).map((item) => (
                  <div key={item.chave} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.75rem 1.05rem', borderBottom: '1px solid #D4D0C7' }}>
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#141413' }}>{item.empresa}</div>
                      <div style={{ fontSize: '12px', color: '#5F5C55', marginTop: '2px' }}>{item.titular} &middot; Aguardando retomada</div>
                    </div>
                    <button type="button" onClick={() => abrirFichaEmpresa(item.idPrincipal)} className="v-btn-secondary" style={{ padding: '0.32rem 0.72rem', fontSize: '10.5px' }}>Retomar &rarr;</button>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </section>

      {/* COLUNA DIREITA (32% OBSIDIANA #141413) */}
      <aside className="v-split-obsidian" style={{ padding: '1.2rem 1.15rem', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.5rem', marginBottom: '0.7rem', borderBottom: '1px solid #2C2C29' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#F3F2EE' }}>
              <span style={{ color: '#E03E1A' }}>//</span> Funil do Evento
            </span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#8C877C', textTransform: 'uppercase' }}>Base {totalElegiveis}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.58rem' }}>
            {etapasFunil.map((et) => {
              const pct = pctFunil(et.qtd);
              return (
                <div key={et.idx}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', marginBottom: '0.3rem' }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: et.gargalo ? '#E03E1A' : '#F3F2EE' }}>
                      <span style={{ color: '#8C877C' }}>{et.idx}</span> {et.label}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600, color: et.gargalo ? '#E03E1A' : '#F3F2EE', fontVariantNumeric: 'tabular-nums' }}>
                      {et.qtd} ({pct}%)
                    </span>
                  </div>
                  <div className="v-funnel-track">
                    <div className={`v-funnel-fill ${et.gargalo ? 'is-bottleneck' : ''}`} style={{ width: `${pct}%`, background: et.gargalo ? '#E03E1A' : et.cor }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ borderTop: '1px solid #2C2C29', paddingTop: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#F3F2EE' }}>
              <span style={{ color: '#E03E1A' }}>//</span> Momento da Aplicação
            </span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#8C877C', fontVariantNumeric: 'tabular-nums' }}>
              {resumoSalao.totalClassificadasMomento} classif.
            </span>
          </div>
          {resumoSalao.semMomentoQtd > 0 && (
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#8C877C', marginBottom: '0.75rem' }}>
              {resumoSalao.semMomentoQtd} ficha(s) ainda sem momento definido
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {resumoSalao.rankingMomentos.map((item) => (
              <div key={item.chave} style={{ padding: '0.45rem 0.65rem', border: `1px solid ${item.lider ? '#E03E1A' : '#2C2C29'}`, background: item.lider ? '#1D1816' : '#181816' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#F3F2EE' }}>{item.icone} {item.titulo}</span>
                  {item.lider && (
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#E03E1A' }}>Líder</span>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontFamily: 'var(--font-mono)', fontSize: '10.5px', color: '#A39F95', marginBottom: '0.3rem', fontVariantNumeric: 'tabular-nums' }}>
                  <span>{item.qtd} {item.qtd === 1 ? 'ficha' : 'fichas'}</span>
                  <span style={{ color: '#F3F2EE' }}>{item.pct}%</span>
                </div>
                <div className="v-funnel-track" style={{ height: '6px' }}>
                  <div className="v-funnel-fill" style={{ width: `${item.pct}%`, background: item.lider ? '#E03E1A' : '#F3F2EE' }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ borderTop: '1px solid #2C2C29', paddingTop: '1rem', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#F3F2EE' }}>
              <span style={{ color: '#E03E1A' }}>//</span> Alertas & Feed Ao Vivo
            </span>
            <button type="button" onClick={() => navigate(ROTAS_SISTEMA.approvals)} className="v-btn-secondary-dark" style={{ padding: '0.26rem 0.55rem', fontSize: '10px' }}>
              Ver Fila &rarr;
            </button>
          </div>

          {resumoSalao.propAlertas.length > 0 && (
            <div className="v-obsidian-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.8rem', maxHeight: '170px', overflowY: 'auto', paddingRight: '0.25rem' }}>
              {resumoSalao.propAlertas.map((alerta) => {
                const isRecusada = ['recusada', 'recusado', 'negado'].includes(String(alerta.status_aprovacao || '').toLowerCase());
                return (
                  <div key={alerta.id} style={{ background: '#1C1B19', border: '1px solid #2C2C29', borderLeft: `3px solid ${isRecusada ? '#E03E1A' : '#C97A10'}`, padding: '0.7rem 0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: isRecusada ? '#E03E1A' : '#E3A342' }}>
                        {isRecusada ? 'Crédito Recusado' : 'Aprovado c/ Ressalva'}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#F3F2EE', marginTop: '2px' }}>{alerta.empresa}</div>
                      {alerta.parecer_financeiro && (
                        <div style={{ fontSize: '11.5px', color: '#A39F95', marginTop: '3px', lineHeight: 1.35 }}>{alerta.parecer_financeiro}</div>
                      )}
                    </div>
                    <button type="button" onClick={() => abrirFichaEmpresa(alerta.id)} className="v-btn-secondary-dark" style={{ padding: '0.28rem 0.55rem', fontSize: '10px', flexShrink: 0 }}>Ficha</button>
                  </div>
                );
              })}
            </div>
          )}

          {feedAoVivo.length === 0 ? (
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#8C877C', margin: 0 }}>Nenhuma movimentação registrada nesta turma ainda.</p>
          ) : (() => {
            const LIMITE_FECHADO = 4;
            const LIMITE_ABERTO = 12;
            const totalLimitado = Math.min(feedAoVivo.length, LIMITE_ABERTO);
            const itensFeed = feedAoVivo.slice(0, feedExpandido ? LIMITE_ABERTO : LIMITE_FECHADO);
            const restantes = totalLimitado - LIMITE_FECHADO;
            return (
              <>
                <div
                  className={feedExpandido ? 'v-obsidian-scroll' : undefined}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    maxHeight: feedExpandido ? '360px' : 'none',
                    overflowY: feedExpandido ? 'auto' : 'visible',
                    paddingRight: feedExpandido ? '0.3rem' : 0
                  }}
                >
                  {itensFeed.map((ev) => {
                    const info = formatarEventoAoVivo(ev);
                    const corIcone = ['#0f172a', '#1e293b', '#334155', '#141413'].includes(String(info.cor || '').toLowerCase()) ? '#F3F2EE' : (info.cor || '#E03E1A');
                    return (
                      <div
                        key={ev.id}
                        onClick={() => navigate(isFinanceiro && (info.rota === '/lunch' || info.rota.startsWith('/interviews')) ? '/companies' : info.rota)}
                        style={{ borderBottom: '1px solid #2C2C29', padding: '0.52rem 0.1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.55rem', cursor: 'pointer' }}
                      >
                        <div style={{ display: 'flex', gap: '0.5rem', minWidth: 0, flex: 1 }}>
                          <div style={{ width: '24px', height: '24px', minWidth: '24px', border: '1px solid #2C2C29', background: '#1C1B19', color: corIcone, display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: '1px' }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '0.9rem' }}>{info.icone}</span>
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 600, fontSize: '12px', color: '#F3F2EE', lineHeight: 1.28 }}>{info.titulo}</div>
                            <div style={{ fontSize: '11px', color: '#A39F95', marginTop: '2px', lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{info.descricao}</div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', color: '#8C877C', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                              {ev.usuario_nome ? `${ev.usuario_nome} · ` : ''}{tempoRelativo(ev.created_at)}
                            </div>
                          </div>
                        </div>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '0.14rem 0.36rem', border: '1px solid #2C2C29', background: '#1C1B19', color: '#F3F2EE', whiteSpace: 'nowrap', flexShrink: 0 }}>
                          {info.badge}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {restantes > 0 && (
                  <button
                    type="button"
                    onClick={() => setFeedExpandido((v) => !v)}
                    className="v-btn-secondary-dark"
                    style={{ width: '100%', justifyContent: 'center', marginTop: '0.6rem', padding: '0.4rem 0.65rem', fontSize: '10px' }}
                  >
                    {feedExpandido ? 'Recolher feed' : `Ver mais (${restantes}) →`}
                  </button>
                )}
              </>
            );
          })()}
        </div>
      </aside>
    </div>
  );
}
