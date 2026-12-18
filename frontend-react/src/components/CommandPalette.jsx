import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useTurma } from '../context/TurmaContext';
import { toastSistema } from '../context/ModalContext';

const formatarCnpj = (valor) => {
  const digits = String(valor || '').replace(/\D/g, '');
  if (digits.length === 14) {
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  return '';
};

export default function CommandPalette({ aberto, aoFechar }) {
  const navigate = useNavigate();
  const { turmaSelecionada, isAdmin } = useTurma();
  const inputRef = useRef(null);

  const [busca, setBusca] = useState('');
  const [indiceSelecionado, setIndiceSelecionado] = useState(0);
  const [clientes, setClientes] = useState([]);
  const [propostas, setPropostas] = useState([]);
  const [carregandoDados, setCarregandoDados] = useState(false);

  const papelUsuario = (() => {
    try {
      const s = JSON.parse(localStorage.getItem('sessao_operador') || '{}');
      return String(s?.usuario?.papel || s?.papel || '').toUpperCase();
    } catch (_) {
      return '';
    }
  })();
  const isFinanceiro = papelUsuario === 'FINANCEIRO';

  useEffect(() => {
    if (!aberto) return;
    setBusca('');
    setIndiceSelecionado(0);
    setTimeout(() => inputRef.current?.focus(), 30);

    const carregar = async () => {
      try {
        setCarregandoDados(true);
        const tId = turmaSelecionada || localStorage.getItem('turma_ativa_id') || '';
        const q = tId ? `?turmaId=${encodeURIComponent(tId)}` : '';
        const [cliRes, propRes] = await Promise.all([
          api.get(`/clientes${q}`).catch(() => []),
          api.get(`/financeiro/propostas${q}`).catch(() => [])
        ]);
        setClientes(Array.isArray(cliRes) ? cliRes : cliRes?.clientes || []);
        setPropostas(Array.isArray(propRes) ? propRes : propRes?.propostas || []);
      } finally {
        setCarregandoDados(false);
      }
    };
    carregar();
  }, [aberto, turmaSelecionada]);

  const copiarTexto = (e, texto, rotulo) => {
    e.stopPropagation();
    if (!texto) return;
    navigator.clipboard?.writeText(texto).then(() => {
      toastSistema(`${rotulo} copiado: ${texto}`, 'sucesso', 2400);
    }).catch(() => {});
  };

  const atalhosNavegacao = useMemo(() => {
    const base = [
      { tipo: 'navegacao', id: 'nav-home', titulo: 'Início (Cockpit Operacional)', subtitulo: 'Visão geral da turma, fila do salão e alertas', icone: 'home', rota: '/home', cor: '#141413' },
      { tipo: 'navegacao', id: 'nav-warroom', titulo: 'War Room & Modo TV', subtitulo: 'Placar executivo ao vivo, Caixa vs. Competência', icone: 'monitoring', rota: '/war-room', cor: '#E03E1A' },
      { tipo: 'navegacao', id: 'nav-companies', titulo: 'Empresas (Check-in & Almoço)', subtitulo: 'Validar almoço pago, cortesia e presença por CNPJ', icone: 'domain', rota: '/companies', cor: '#E03E1A' },
      ...(!isFinanceiro ? [
        { tipo: 'navegacao', id: 'nav-lunch', titulo: 'Salão & Mesas', subtitulo: 'Mapa de mesas, alocação de casais e escalação de consultores', icone: 'restaurant', rota: '/lunch', cor: '#141413' },
        { tipo: 'navegacao', id: 'nav-interviews', titulo: 'Entrevistas & Fechamento', subtitulo: 'Fichas comerciais, cashback e emissão de propostas', icone: 'assignment', rota: '/interviews', cor: '#141413' }
      ] : []),
      { tipo: 'navegacao', id: 'nav-approvals', titulo: 'Aprovações (Financeiro & Alçada)', subtitulo: 'Análise de propostas, Serasa e exportação CSV', icone: 'verified', rota: '/approvals', cor: '#1A5E42' },
      ...((isAdmin || isFinanceiro) ? [
        { tipo: 'navegacao', id: 'nav-cashback', titulo: 'Cashback Empresas', subtitulo: 'Consulta de créditos e abatimentos por CNPJ', icone: 'savings', rota: '/cashback', cor: '#1A5E42' }
      ] : []),
      ...(isAdmin ? [
        { tipo: 'navegacao', id: 'nav-users', titulo: 'Usuários & Acessos', subtitulo: 'Gerenciar operadores, consultores e permissões', icone: 'manage_accounts', rota: '/admin/users', cor: '#5F5C55' },
        { tipo: 'navegacao', id: 'nav-admin-comp', titulo: 'Cadastro Geral (CNPJs)', subtitulo: 'Base cadastral mestre de empresas', icone: 'corporate_fare', rota: '/admin/companies', cor: '#5F5C55' },
        { tipo: 'navegacao', id: 'nav-cohorts', titulo: 'Turmas & Eventos', subtitulo: 'Ativar/encerrar edições e configurar metas', icone: 'event', rota: '/admin/cohorts', cor: '#5F5C55' },
        { tipo: 'navegacao', id: 'nav-rules', titulo: 'Regras Comerciais', subtitulo: 'Tabela de preços, descontos e alçadas', icone: 'rule', rota: '/admin/rules', cor: '#5F5C55' },
        { tipo: 'navegacao', id: 'nav-audit', titulo: 'Trilha de Auditoria', subtitulo: 'Histórico completo de ações críticas no evento', icone: 'history_edu', rota: '/admin/audit', cor: '#5F5C55' }
      ] : [])
    ];
    return base;
  }, [isAdmin, isFinanceiro]);

  const resultados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');

    if (!q) {
      return atalhosNavegacao.slice(0, 7);
    }

    const navMatches = atalhosNavegacao.filter(
      (n) => n.titulo.toLowerCase().includes(q) || n.subtitulo.toLowerCase().includes(q)
    );

    const empMatches = [];
    const chavesVistas = new Set();
    for (const c of clientes) {
      const empNome = String(c.empresa || '').trim();
      const partNome = String(c.nome_participante || c.nome || '').trim();
      const cnpjFmt = formatarCnpj(c.cnpj || c.cpf_cnpj);
      const cnpjDigits = cnpjFmt.replace(/\D/g, '');

      const bateu =
        empNome.toLowerCase().includes(q) ||
        partNome.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && cnpjDigits.includes(qDigits)) ||
        (c.mesa_alocada && `mesa ${c.mesa_alocada}`.includes(q));

      if (!bateu) continue;

      const chave = cnpjDigits.length === 14 ? `cnpj:${cnpjDigits}` : `id:${c.id}`;
      if (chavesVistas.has(chave)) continue;
      chavesVistas.add(chave);

      const isGiant = Boolean(c.membro_giants) || String(c.origem || '').toUpperCase().includes('GIAN');
      empMatches.push({
        tipo: 'empresa',
        id: `emp-${c.id}`,
        titulo: empNome || partNome || `Ficha #${c.id}`,
        subtitulo: [
          partNome && empNome ? partNome : null,
          cnpjFmt ? `CNPJ ${cnpjFmt}` : null,
          c.mesa_alocada ? `Mesa ${c.mesa_alocada}` : null,
          isGiant ? 'Membro GIANTS' : null
        ].filter(Boolean).join(' · '),
        icone: isGiant ? 'workspace_premium' : 'business',
        rota: isFinanceiro ? '/companies' : `/interviews/${c.id}/edit`,
        cor: isGiant ? '#141413' : '#E03E1A',
        textoCopiar: cnpjFmt || null,
        rotuloCopiar: 'CNPJ'
      });

      if (empMatches.length >= 6) break;
    }

    const propMatches = propostas
      .filter((p) => {
        const proto = `prop-${String(p.id).padStart(3, '0')}`;
        return (
          proto.includes(q) ||
          String(p.empresa || '').toLowerCase().includes(q) ||
          String(p.produto_nome || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 4)
      .map((p) => {
        const proto = `PROP-${String(p.id).padStart(3, '0')}`;
        return {
          tipo: 'proposta',
          id: `prop-${p.id}`,
          titulo: `${proto} · ${p.empresa || 'Empresa'}`,
          subtitulo: `${p.produto_nome || 'Contrato'} · Status: ${String(p.status_aprovacao || 'pendente').toUpperCase()}`,
          icone: 'receipt_long',
          rota: '/approvals',
          cor: '#1A5E42',
          textoCopiar: proto,
          rotuloCopiar: 'Protocolo'
        };
      });

    return [...empMatches, ...propMatches, ...navMatches].slice(0, 10);
  }, [busca, atalhosNavegacao, clientes, propostas, isFinanceiro]);

  useEffect(() => {
    setIndiceSelecionado(0);
  }, [busca]);

  const executarItem = (item) => {
    if (!item) return;
    aoFechar();
    navigate(item.rota);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      aoFechar();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceSelecionado((prev) => (resultados.length > 0 ? (prev + 1) % resultados.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceSelecionado((prev) => (resultados.length > 0 ? (prev - 1 + resultados.length) % resultados.length : 0));
    } else if (e.key === 'Enter' && resultados[indiceSelecionado]) {
      e.preventDefault();
      executarItem(resultados[indiceSelecionado]);
    }
  };

  if (!aberto) return null;

  return (
    <div
      onClick={aoFechar}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(20, 20, 19, 0.58)',
        zIndex: 10040,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '10vh 1rem 1rem'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '640px',
          background: '#FAF9F5',
          borderRadius: 0,
          border: '1px solid #141413',
          borderTop: '3px solid #E03E1A',
          boxShadow: 'none',
          overflow: 'hidden',
          animation: 'modalScaleIn 0.14s ease-out'
        }}
      >
        {/* Campo de busca */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.7rem',
            padding: '0.85rem 1.05rem',
            borderBottom: '1px solid #141413',
            background: '#FAF9F5'
          }}
        >
          <span className="material-symbols-outlined" style={{ color: '#E03E1A', fontSize: '1.25rem' }}>
            search
          </span>
          <input
            ref={inputRef}
            type="text"
            className="palette-search-input"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Buscar empresa, CNPJ, participante, mesa, PROP-001 ou tela..."
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              fontFamily: "'Space Grotesk', system-ui, sans-serif",
              fontSize: '0.94rem',
              fontWeight: 500,
              color: '#141413',
              background: 'transparent',
              boxShadow: 'none'
            }}
          />
          {carregandoDados && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: '0.66rem',
                color: '#5F5C55',
                fontWeight: 500,
                textTransform: 'uppercase',
                letterSpacing: '0.06em'
              }}
            >
              Sincronizando...
            </span>
          )}
          <kbd
            onClick={aoFechar}
            style={{
              background: '#F3F2EE',
              border: '1px solid #141413',
              borderRadius: 0,
              padding: '0.16rem 0.45rem',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.66rem',
              fontWeight: 600,
              color: '#141413',
              cursor: 'pointer'
            }}
          >
            ESC
          </kbd>
        </div>

        {/* Lista de resultados */}
        <div style={{ maxHeight: '380px', overflowY: 'auto', padding: '0.4rem' }}>
          {resultados.length === 0 ? (
            <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#5F5C55', fontSize: '0.86rem' }}>
              Nenhum resultado encontrado para <strong style={{ color: '#141413' }}>"{busca}"</strong> nesta turma.
            </div>
          ) : (
            resultados.map((item, idx) => {
              const ativo = idx === indiceSelecionado;
              return (
                <div
                  key={item.id}
                  onMouseEnter={() => setIndiceSelecionado(idx)}
                  onClick={() => executarItem(item)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.7rem',
                    padding: '0.62rem 0.78rem',
                    borderRadius: 0,
                    cursor: 'pointer',
                    background: ativo ? '#E9E6DD' : 'transparent',
                    border: ativo ? '1px solid #141413' : '1px solid transparent',
                    borderLeft: ativo ? '3px solid #E03E1A' : '3px solid transparent',
                    boxShadow: 'none'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.68rem', minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: 0,
                        background: ativo ? '#141413' : '#F3F2EE',
                        border: `1px solid ${ativo ? '#141413' : '#D4D0C7'}`,
                        color: ativo ? '#E03E1A' : item.cor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '1.1rem' }}>{item.icone}</span>
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontFamily: "'Space Grotesk', system-ui, sans-serif",
                          fontSize: '0.87rem',
                          fontWeight: 700,
                          color: '#141413',
                          fontVariantNumeric: 'tabular-nums',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {item.titulo}
                      </div>
                      <div
                        style={{
                          fontFamily: "'IBM Plex Mono', monospace",
                          fontSize: '0.68rem',
                          color: '#5F5C55',
                          fontVariantNumeric: 'tabular-nums',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {item.subtitulo}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                    {item.textoCopiar && (
                      <button
                        type="button"
                        className="btn-copy-chip"
                        onClick={(e) => copiarTexto(e, item.textoCopiar, item.rotuloCopiar)}
                        title={`Copiar ${item.rotuloCopiar}`}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '0.85rem' }}>content_copy</span>
                        {item.rotuloCopiar}
                      </button>
                    )}
                    <span className="material-symbols-outlined" style={{ fontSize: '1rem', color: ativo ? '#E03E1A' : '#C4BFB5' }}>
                      keyboard_return
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Rodapé de atalhos */}
        <div
          style={{
            background: '#F3F2EE',
            borderTop: '1px solid #141413',
            padding: '0.5rem 1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.64rem',
            color: '#5F5C55',
            letterSpacing: '0.04em',
            textTransform: 'uppercase'
          }}
        >
          <span>↑ ↓ navegar · Enter abrir · Ctrl+K global</span>
          <span style={{ fontWeight: 600, color: '#141413' }}>GIANTS Quick Jump</span>
        </div>
      </div>
    </div>
  );
}