import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { Link, useLocation } from 'react-router-dom';
import { useMenu } from '../context/MenuContext';
import { useTurma } from '../context/TurmaContext';

const formatarNomeCurto = (nomeCompleto) => {
  const partes = String(nomeCompleto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (partes.length === 0) return 'Operador';
  if (partes.length === 1) return partes[0];
  return `${partes[0]} ${partes[partes.length - 1]}`;
};

const obterIniciais = (nomeCompleto) => {
  const partes = String(nomeCompleto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (partes.length === 0) return 'OP';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase();
};

const lerSessaoSegura = () => {
  try {
    const sessaoRaw = localStorage.getItem('sessao_operador');
    return sessaoRaw ? JSON.parse(sessaoRaw) : null;
  } catch {
    return null;
  }
};

export default function Sidebar() {
  const location = useLocation();
  const { turmaSelecionada } = useTurma();

  // Sessão e identificação de perfil
  const sessao = lerSessaoSegura();
  const usuario = sessao?.usuario || sessao || {};
  const papel = (usuario.papel || sessao?.papel || 'ENTREVISTADOR').toUpperCase();
  const isAdmin = papel === 'ADMIN';
  const isFinanceiro = papel === 'FINANCEIRO';
  const podeVerCashback = papel === 'ADMIN' || papel === 'FINANCEIRO';

  const {
    isMenuOpen,
    closeMenu,
    isSidebarCollapsed,
    toggleSidebarCollapsed
  } = useMenu();

  const [esconderModoTv, setEsconderModoTv] = useState(
    () => new URLSearchParams(window.location.search).get('tv') === '1'
  );

  useEffect(() => {
    const onTvMode = (e) => setEsconderModoTv(Boolean(e.detail));
    window.addEventListener('warroom-tv-mode', onTvMode);
    return () => window.removeEventListener('warroom-tv-mode', onTvMode);
  }, []);

  const [badges, setBadges] = useState({
    empresas: 0,
    mesas: 0,
    entrevistas: 0,
    aprovacoes: 0
  });

  const carregarBadges = useCallback(async () => {
    try {
      const tId = turmaSelecionada || localStorage.getItem('turma_ativa_id') || '';
      if (!tId) return;

      const [cliRes, propRes] = await Promise.all([
        api.get(`/clientes?turmaId=${encodeURIComponent(tId)}`).catch(() => []),
        api.get(`/financeiro/propostas?turmaId=${encodeURIComponent(tId)}`).catch(() => [])
      ]);

      const clientes = Array.isArray(cliRes) ? cliRes : cliRes?.clientes || [];
      const propostas = Array.isArray(propRes) ? propRes : propRes?.propostas || [];

      const grupos = new Map();
      for (const c of clientes) {
        const isGiant = Boolean(c.membro_giants) || String(c.origem || '').toUpperCase().includes('GIAN');
        if (isGiant) continue;

        const cnpjDigits = String(c.cnpj || c.cpf_cnpj || '').replace(/\D/g, '');
        const chave = cnpjDigits.length === 14
          ? `cnpj:${cnpjDigits}`
          : `emp:${String(c.empresa || c.id).trim().toLowerCase()}`;

        if (!grupos.has(chave)) {
          grupos.set(chave, []);
        }
        grupos.get(chave).push(c);
      }

      let pendAlmoco = 0;
      let pendMesa = 0;
      let emMesa = 0;

      for (const membros of grupos.values()) {
        const encerrado = membros.some((m) => {
          const st = String(m.status_aprovacao || '').toLowerCase();
          const et = String(m.etapa_funil || '').toLowerCase();
          return (
            Boolean(m.ficha_fechada) ||
            ['aprovada', 'aprovado', 'aprovada_com_ressalva', 'recusada', 'recusado'].includes(st) ||
            ['aguardando_aprovacao', 'fechamento', 'concluido', 'concluida', 'vendido', 'decisao_futura', 'nao_fechou', 'reprovado'].includes(et)
          );
        });
        if (encerrado) continue;

        const almocoOk = membros.some((m) => Boolean(m.almoco_pago || m.cortesia_almoco || m.atendimento_sem_almoco));
        const temMesa = membros.some((m) => m.mesa_alocada !== null && m.mesa_alocada !== undefined && String(m.mesa_alocada) !== '');

        if (!almocoOk) {
          pendAlmoco += 1;
        } else if (!temMesa) {
          pendMesa += 1;
        } else {
          emMesa += 1;
        }
      }

      const aprovacoesPendentes = propostas.filter(
        (p) => String(p.status_aprovacao || 'pendente').toLowerCase() === 'pendente'
      ).length;

      setBadges({
        empresas: pendAlmoco,
        mesas: pendMesa,
        entrevistas: emMesa,
        aprovacoes: aprovacoesPendentes
      });
    } catch (_) {}
  }, [turmaSelecionada]);

  useEffect(() => {
    carregarBadges();
    const timer = setInterval(carregarBadges, 45000);
    return () => clearInterval(timer);
  }, [carregarBadges, location.pathname]);

  const menuVisao = [
    { label: 'Início', path: '/home', icon: 'home', badge: 0 },
    { label: 'War Room', path: '/war-room', icon: 'monitoring', badge: 0 }
  ];

  const menuOperacao = [
    { label: 'Empresas', path: '/companies', icon: 'domain', badge: badges.empresas, badgeTitle: 'Empresas com almoço pendente' },
    ...(!isFinanceiro ? [{ label: 'Salão & Mesas', path: '/lunch', icon: 'restaurant', badge: badges.mesas, badgeTitle: 'Empresas aguardando mesa' }] : []),
    ...(!isFinanceiro ? [{ label: 'Entrevistas', path: '/interviews', icon: 'assignment', badge: badges.entrevistas, badgeTitle: 'Empresas em atendimento na mesa' }] : []),
    { label: 'Aprovações', path: '/approvals', icon: 'verified', badge: badges.aprovacoes, badgeTitle: 'Propostas pendentes de aprovação' },
    ...(podeVerCashback ? [{ label: 'Cashback Empresas', path: '/cashback', icon: 'savings', badge: 0 }] : [])
  ];

  const menuAdmin = [
    { label: 'Usuários & Acessos', path: '/admin/users', icon: 'manage_accounts', badge: 0 },
    { label: 'Cadastro Geral (CNPJs)', path: '/admin/companies', icon: 'corporate_fare', badge: 0 },
    { label: 'Turmas & Eventos', path: '/admin/cohorts', icon: 'event', badge: 0 },
    { label: 'Regras Comerciais', path: '/admin/rules', icon: 'rule', badge: 0 },
    { label: 'Trilha de Auditoria', path: '/admin/audit', icon: 'history_edu', badge: 0 }
  ];

  const isRotaAtiva = (path) =>
    location.pathname === path || (path !== '/home' && location.pathname.startsWith(path));

  const linkEstilo = (path) => {
    const ativo = isRotaAtiva(path);
    return {
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: isSidebarCollapsed ? 'center' : 'space-between',
      gap: isSidebarCollapsed ? 0 : '0.6rem',
      padding: isSidebarCollapsed ? '0.65rem 3px 0.65rem 0' : '0.58rem 0.72rem',
      borderRadius: 0,
      borderLeft: ativo ? '3px solid #E03E1A' : '3px solid transparent',
      textDecoration: 'none',
      fontFamily: "'Space Grotesk', system-ui, sans-serif",
      fontWeight: ativo ? 700 : 500,
      fontSize: '0.84rem',
      letterSpacing: '-0.01em',
      color: ativo ? '#FAF9F5' : '#141413',
      background: ativo ? '#141413' : 'transparent',
      transition: 'background-color 0.14s ease, color 0.14s ease',
      marginBottom: '0.12rem'
    };
  };

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout', {});
    } catch (_) {
    } finally {
      localStorage.removeItem('sessao_operador');
      window.location.href = '/login';
    }
  };

  useEffect(() => {
    api.get('/usuarios').then((users) => {
      if (Array.isArray(users)) {
        const uEmail = (usuario.email || sessao?.email || '').toLowerCase();
        const dbUser = users.find((u) => u.email?.toLowerCase() === uEmail || u.id === usuario.id);
        if (dbUser && dbUser.papel) {
          const papelBanco = dbUser.papel.toUpperCase();
          if (papelBanco !== papel) {
            const atualizada = {
              ...sessao,
              papel: papelBanco,
              nome: dbUser.nome,
              usuario: {
                ...usuario,
                id: dbUser.id,
                nome: dbUser.nome,
                papel: papelBanco,
                ativo: dbUser.ativo
              }
            };
            localStorage.setItem('sessao_operador', JSON.stringify(atualizada));
            window.location.reload();
          }
        }
      }
    }).catch(() => {});
  }, []);

  const larguraSidebar = isSidebarCollapsed ? '72px' : '244px';
  const nomeCompletoUsuario = usuario.nome || 'Operador';
  const nomeCurtoUsuario = formatarNomeCurto(nomeCompletoUsuario);
  const iniciaisUsuario = obterIniciais(nomeCompletoUsuario);

  const renderSectionLabel = (index, title) => {
    if (isSidebarCollapsed) return null;
    return (
      <span
        style={{
          display: 'block',
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: '0.62rem',
          fontWeight: 600,
          color: '#5F5C55',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: '0.4rem',
          paddingLeft: '0.6rem'
        }}
      >
        <span style={{ color: '#E03E1A' }}>{index} /</span> {title}
      </span>
    );
  };

  const renderItemMenu = (item) => {
    const ativo = isRotaAtiva(item.path);
    const temBadge = Number(item.badge || 0) > 0;
    const tooltip = temBadge
      ? `${item.label} (${item.badge} ${item.badgeTitle || 'pendente(s)'})`
      : item.label;

    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={closeMenu}
        title={tooltip}
        aria-current={ativo ? 'page' : undefined}
        style={linkEstilo(item.path)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
          <span
            className="material-symbols-outlined"
            style={{ fontSize: '1.15rem', flexShrink: 0, color: ativo ? '#E03E1A' : '#5F5C55' }}
          >
            {item.icon}
          </span>
          {!isSidebarCollapsed && (
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {item.label}
            </span>
          )}
        </div>

        {!isSidebarCollapsed && temBadge && (
          <span
            style={{
              background: ativo ? '#E03E1A' : '#FBEAE6',
              color: ativo ? '#FFFFFF' : '#E03E1A',
              border: '1px solid #E03E1A',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.66rem',
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              padding: '0.04rem 0.38rem',
              borderRadius: 0,
              lineHeight: 1.35,
              flexShrink: 0
            }}
          >
            {item.badge}
          </span>
        )}

        {isSidebarCollapsed && temBadge && (
          <span
            style={{
              position: 'absolute',
              top: '4px',
              right: '8px',
              minWidth: '16px',
              height: '16px',
              padding: '0 3px',
              borderRadius: 0,
              background: '#E03E1A',
              color: '#FFFFFF',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.6rem',
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid #FAF9F5'
            }}
          >
            {item.badge}
          </span>
        )}
      </Link>
    );
  };

  if (esconderModoTv) return null;

  return (
    <>
      <div className={`sidebar-overlay ${isMenuOpen ? 'open' : ''}`} onClick={closeMenu}></div>
      <aside
        className={`sidebar-container ${isMenuOpen ? 'open' : ''}`}
        style={{
          width: larguraSidebar,
          minWidth: larguraSidebar,
          background: '#FAF9F5',
          borderRight: '1px solid #141413',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          height: '100vh',
          boxSizing: 'border-box',
          overflowY: 'auto',
          overflowX: 'hidden',
          boxShadow: 'none',
          transition: 'width 0.18s ease, min-width 0.18s ease'
        }}
      >
        {/* Topo e Menus */}
        <div style={{ padding: isSidebarCollapsed ? '0.9rem 0.45rem' : '1rem 0.7rem' }}>
          {/* Identidade do Sistema + Botão Retrátil */}
          <div
            style={{
              display: 'flex',
              flexDirection: isSidebarCollapsed ? 'column' : 'row',
              alignItems: 'center',
              justifyContent: isSidebarCollapsed ? 'center' : 'space-between',
              gap: '0.5rem',
              marginBottom: '1.25rem',
              paddingBottom: '0.9rem',
              borderBottom: '1px solid #141413',
              paddingLeft: isSidebarCollapsed ? 0 : '0.2rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.58rem', minWidth: 0 }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 0,
                  background: '#141413',
                  border: '1px solid #141413',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#E03E1A',
                  flexShrink: 0
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '1.1rem' }}>rocket_launch</span>
              </div>
              {!isSidebarCollapsed && (
                <div style={{ minWidth: 0 }}>
                  <h2
                    style={{
                      fontFamily: "'Space Grotesk', system-ui, sans-serif",
                      fontSize: '1.02rem',
                      fontWeight: 700,
                      color: '#141413',
                      margin: 0,
                      letterSpacing: '-0.03em',
                      lineHeight: 1.05,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    GIANTS<span style={{ color: '#E03E1A' }}>.</span>
                  </h2>
                  <span
                    style={{
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontSize: '0.6rem',
                      color: '#5F5C55',
                      fontWeight: 500,
                      display: 'block',
                      whiteSpace: 'nowrap',
                      textTransform: 'uppercase',
                      letterSpacing: '0.07em',
                      marginTop: '2px'
                    }}
                  >
                    Grupo Acelerador
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title={isSidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
              style={{
                width: isSidebarCollapsed ? '34px' : '26px',
                height: '26px',
                borderRadius: 0,
                border: '1px solid #141413',
                background: '#F3F2EE',
                color: '#141413',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '1rem' }}>
                {isSidebarCollapsed ? 'chevron_right' : 'chevron_left'}
              </span>
            </button>
          </div>

          {/* Bloco 1: Visão Executiva */}
          <div style={{ marginBottom: '1rem' }}>
            {renderSectionLabel('01', 'Visão Geral')}
            <nav>{menuVisao.map(renderItemMenu)}</nav>
          </div>

          {/* Bloco 2: Jornada Operacional do Evento */}
          <div style={{ marginBottom: '1rem', borderTop: '1px solid #D4D0C7', paddingTop: '0.85rem' }}>
            {renderSectionLabel('02', 'Operação do Evento')}
            <nav>{menuOperacao.map(renderItemMenu)}</nav>
          </div>

          {/* Bloco 3: Administração (Visível apenas para ADMIN) */}
          {isAdmin && (
            <div style={{ borderTop: '1px solid #D4D0C7', paddingTop: '0.85rem' }}>
              {renderSectionLabel('03', 'Administração')}
              <nav>{menuAdmin.map(renderItemMenu)}</nav>
            </div>
          )}
        </div>

        {/* Rodapé: Operador Logado */}
        <div style={{ padding: isSidebarCollapsed ? '0.8rem 0.45rem' : '0.8rem 0.75rem', borderTop: '1px solid #141413', background: '#F3F2EE' }}>
          {isSidebarCollapsed ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
              <div
                title={`${nomeCompletoUsuario} (${papel})`}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 0,
                  background: '#141413',
                  color: '#FAF9F5',
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {iniciaisUsuario}
              </div>
              <button
                type="button"
                onClick={() => { closeMenu(); handleLogout(); }}
                title="Sair do Sistema"
                style={{
                  background: '#FAF9F5',
                  border: '1px solid #141413',
                  cursor: 'pointer',
                  color: '#141413',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '32px',
                  height: '28px',
                  borderRadius: 0
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '1.05rem' }}>logout</span>
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: 0,
                    background: '#141413',
                    color: '#FAF9F5',
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  {iniciaisUsuario}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span
                    title={nomeCompletoUsuario}
                    style={{
                      fontFamily: "'Space Grotesk', system-ui, sans-serif",
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: '#141413',
                      display: 'block',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {nomeCurtoUsuario}
                  </span>
                  <span
                    style={{
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontSize: '0.62rem',
                      fontWeight: 600,
                      color: '#E03E1A',
                      display: 'block',
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em'
                    }}
                  >
                    {papel || 'ADMIN'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => { closeMenu(); handleLogout(); }}
                title="Sair do Sistema"
                style={{
                  background: '#FAF9F5',
                  border: '1px solid #141413',
                  cursor: 'pointer',
                  color: '#141413',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.32rem 0.5rem',
                  borderRadius: 0,
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: '0.64rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  flexShrink: 0
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '0.95rem' }}>logout</span>
                Sair
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}