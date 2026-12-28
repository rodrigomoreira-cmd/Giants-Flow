import { lazyWithRetry } from './utils/chunkRecovery';
import React, { Suspense, lazy, useEffect, useState, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';

import Sidebar from './components/Sidebar';
import Header from './components/Header';
import { TurmaProvider, useTurma } from './context/TurmaContext';
import { MenuProvider } from './context/MenuContext';
import { SystemModalProvider } from './context/ModalContext';
import { useRealtimeSync } from './hooks/useRealtimeSync';

import Login, { AuthCallbackPopup } from './pages/Login';
import { obterSessaoValida, iniciarMonitorSessao, sessaoSupabaseValidada, validarSessaoSupabase } from './lib/session';
import Home from './pages/Home';
import ProposalContractPdf from './pages/ProposalContractPdf';
import FichaPdf from './pages/FichaPdf';

const Companies = lazyWithRetry(() => import('./pages/Companies'));
const CompanyDetail = lazyWithRetry(() => import('./pages/CompanyDetail'));
const WarRoom = lazyWithRetry(() => import('./pages/WarRoom'));
const Interviews = lazyWithRetry(() => import('./pages/Interviews'));
const InterviewDetail = lazyWithRetry(() => import('./pages/InterviewDetail'));
const InterviewEdit = lazyWithRetry(() => import('./pages/InterviewEdit'));
const Approvals = lazyWithRetry(() => import('./pages/Approvals'));
const CashbackCompanies = lazyWithRetry(() => import('./pages/CashbackCompanies'));
const Lunch = lazyWithRetry(() => import('./pages/Lunch'));
const AdminUsers = lazyWithRetry(() => import('./pages/AdminUsers'));
const AdminCompanies = lazyWithRetry(() => import('./pages/AdminCompanies'));
const AdminCohorts = lazyWithRetry(() => import('./pages/AdminCohorts'));
const AdminRules = lazyWithRetry(() => import('./pages/AdminRules'));
const AuditLogs = lazyWithRetry(() => import('./pages/AuditLogs'));

function RotaAutorizada({ children, permitir, bloquear }) {
  const [estado, setEstado] = useState(() => {
    const s = obterSessaoValida();
    if (!s) return { status: 'negado', sessao: null };
    if (sessaoSupabaseValidada()) return { status: 'ok', sessao: s };
    return { status: 'verificando', sessao: s };
  });

  useEffect(() => {
    iniciarMonitorSessao();
    let ativo = true;

    const verificar = async () => {
      const local = obterSessaoValida();
      if (!local) {
        if (ativo) setEstado({ status: 'negado', sessao: null });
        return;
      }
      if (sessaoSupabaseValidada()) {
        if (ativo) setEstado({ status: 'ok', sessao: local });
        return;
      }
      const ok = await validarSessaoSupabase(false);
      if (!ativo) return;
      if (!ok) {
        setEstado({ status: 'negado', sessao: null });
        return;
      }
      setEstado({ status: 'ok', sessao: obterSessaoValida() || local });
    };

    verificar();

    const onSessaoAtualizada = () => {
      const atual = obterSessaoValida();
      if (!ativo) return;
      if (!atual) {
        setEstado({ status: 'negado', sessao: null });
      } else if (sessaoSupabaseValidada()) {
        setEstado({ status: 'ok', sessao: atual });
      }
    };

    window.addEventListener('sessao_atualizada', onSessaoAtualizada);
    return () => {
      ativo = false;
      window.removeEventListener('sessao_atualizada', onSessaoAtualizada);
    };
  }, []);

  if (estado.status === 'negado') return <Navigate to="/login" replace />;
  if (estado.status === 'verificando') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#F3F2EE',
          color: '#5F5C55',
          fontFamily: "'IBM Plex Mono', monospace",
          fontWeight: 600,
          fontSize: '0.72rem',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
        }}
      >
        Validando sessão...
      </div>
    );
  }

  const papel = String(estado.sessao?.usuario?.papel || estado.sessao?.papel || '').toUpperCase();
  if (Array.isArray(permitir) && !permitir.includes(papel)) {
    return <Navigate to="/home" replace />;
  }
  if (Array.isArray(bloquear) && bloquear.includes(papel)) {
    return <Navigate to="/home" replace />;
  }
  return children;
}

function SincronizadorRealtime() {
  const { turmaSelecionada, recarregarTurmas } = useTurma();

  const aoSincronizar = useCallback(
    (payload) => {
      if (payload?.table === 'turmas') {
        recarregarTurmas?.();
      }
    },
    [recarregarTurmas]
  );

  useRealtimeSync(turmaSelecionada, aoSincronizar, ['fichas', 'propostas', 'mesas', 'turmas']);
  return null;
}

function LayoutComSidebar({ children }) {
  const [isModoTv, setIsModoTv] = useState(
    () => new URLSearchParams(window.location.search).get('tv') === '1'
  );

  useEffect(() => {
    const onTvMode = (e) => setIsModoTv(Boolean(e.detail));
    window.addEventListener('warroom-tv-mode', onTvMode);
    return () => window.removeEventListener('warroom-tv-mode', onTvMode);
  }, []);

  return (
    <div className="vertice-shell" data-tv={isModoTv ? 'true' : 'false'}
      style={{
        display: 'flex',
        width: '100%',
        height: '100vh',
        overflow: 'hidden',
        background: isModoTv ? '#060911' : '#F3F2EE',
        margin: 0,
        padding: 0,
      }}
    >
      <SincronizadorRealtime />
      <Sidebar />
      <main
        style={{
          flex: 1,
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        <Header />
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            maxWidth: '100%',
          }}
        >
          <Suspense
            fallback={
              <div
                style={{
                  padding: '2.5rem',
                  textAlign: 'center',
                  color: '#5F5C55',
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontWeight: 600,
                  fontSize: '0.72rem',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                Carregando módulo...
              </div>
            }
          >
            {children}
          </Suspense>
        </div>
      </main>
    </div>
  );
}

const comLayout = (elemento, regras = {}) => (
  <RotaAutorizada {...regras}>
    <LayoutComSidebar>{elemento}</LayoutComSidebar>
  </RotaAutorizada>
);

function isJanelaOAuthPopup() {
  if (typeof window === 'undefined') return false;
  if (window.location.pathname === '/auth/callback' || window.name === 'giants-google-oauth') {
    try { localStorage.removeItem('giants_oauth_popup_ts'); } catch {}
    return true;
  }
  try {
    const ts = Number(localStorage.getItem('giants_oauth_popup_ts') || 0);
    if (ts && (Date.now() - ts) < 300000 && (window.opener !== null || window.outerWidth <= 680)) {
      localStorage.removeItem('giants_oauth_popup_ts');
      return true;
    }
  } catch {}
  return false;
}

export default function App() {
  const [modoPopupOAuth] = useState(() => isJanelaOAuthPopup());
  if (modoPopupOAuth) {
    return <AuthCallbackPopup />;
  }
  return (
    <BrowserRouter>
      <TurmaProvider>
        <SystemModalProvider>
          <MenuProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/auth/callback" element={<AuthCallbackPopup />} />

              {/* Rotas Oficiais GIANTS Flow */}
              <Route path="/home" element={comLayout(<Home />)} />
              <Route path="/companies" element={comLayout(<Companies />)} />
              <Route path="/war-room" element={comLayout(<WarRoom />)} />
              <Route path="/companies/:id" element={comLayout(<CompanyDetail />)} />
              <Route path="/interviews" element={comLayout(<Interviews />, { bloquear: ['FINANCEIRO'] })} />
              <Route path="/interviews/:id" element={comLayout(<InterviewDetail />, { bloquear: ['FINANCEIRO'] })} />
              <Route path="/interviews/:id/pdf" element={<RotaAutorizada bloquear={['FINANCEIRO']}><FichaPdf /></RotaAutorizada>} />
              <Route path="/interviews/:id/edit" element={comLayout(<InterviewEdit />, { bloquear: ['FINANCEIRO'] })} />
              <Route path="/approvals" element={comLayout(<Approvals />)} />
              <Route path="/proposals/:id/contract" element={<RotaAutorizada><ProposalContractPdf /></RotaAutorizada>} />
              <Route path="/cashback" element={comLayout(<CashbackCompanies />, { permitir: ['ADMIN', 'FINANCEIRO'] })} />
              <Route path="/lunch" element={comLayout(<Lunch />, { bloquear: ['FINANCEIRO'] })} />
              <Route path="/reports" element={<Navigate to="/home" replace />} />

              {/* Administração */}
              <Route path="/admin/users" element={comLayout(<AdminUsers />, { permitir: ['ADMIN'] })} />
              <Route path="/admin/companies" element={comLayout(<AdminCompanies />, { permitir: ['ADMIN'] })} />
              <Route path="/admin/cohorts" element={comLayout(<AdminCohorts />, { permitir: ['ADMIN'] })} />
              <Route path="/admin/rules" element={comLayout(<AdminRules />, { permitir: ['ADMIN'] })} />
              <Route path="/admin/audit" element={comLayout(<AuditLogs />, { permitir: ['ADMIN'] })} />

              {/* Redirecionamentos de Compatibilidade */}
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/fichas" element={<Navigate to="/companies" replace />} />
              <Route path="/entrevistas" element={<Navigate to="/interviews" replace />} />
              <Route path="/propostas" element={<Navigate to="/approvals" replace />} />
              <Route path="/mesas" element={<Navigate to="/lunch" replace />} />

              <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
          </MenuProvider>
        </SystemModalProvider>
      </TurmaProvider>
    </BrowserRouter>
  );
}