import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useTurma } from '../context/TurmaContext';

const obterSessao = () => {
  try {
    const raw = localStorage.getItem('sessao_operador');
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
};

export const formatarEventoAoVivo = (ev) => {
  const acao = String(ev.acao || '').toUpperCase();
  const temAlvo = Boolean(ev.empresa || ev.ficha_id);
  const emp = ev.empresa || (ev.ficha_id ? `Ficha #${ev.ficha_id}` : 'Operação em Lote');
  const det = String(ev.detalhes || '');

  if (acao === 'EMISSAO_PROPOSTA') {
    const aguardaGestor = det.includes('AGUARDA GESTOR COMERCIAL');
    return {
      titulo: aguardaGestor ? `Liberação Comercial Pendente: ${emp}` : `Proposta Emitida: ${emp}`,
      descricao: det || 'Proposta comercial registrada na mesa.',
      icone: aguardaGestor ? 'gavel' : 'description',
      cor: aguardaGestor ? '#C97A10' : '#141413',
      fundo: aguardaGestor ? '#FDF5E6' : '#E9E6DD',
      badge: aguardaGestor ? 'Aguarda Gestor' : 'Fila Financeiro',
      rota: '/approvals',
      prioridadeAlta: true,
      somenteGestor: aguardaGestor
    };
  }

  if (acao === 'APROVACAO_ALCADA_COMERCIAL') {
    return {
      titulo: `Liberação Comercial Aprovada: ${emp}`,
      descricao: det || 'Gestor autorizou a condição e encaminhou ao Financeiro.',
      icone: 'verified',
      cor: '#1A5E42',
      fundo: '#EBF2EE',
      badge: 'Aval Comercial OK',
      rota: '/approvals',
      prioridadeAlta: true,
      somenteGestor: false
    };
  }

  if (acao === 'RECUSA_ALCADA_COMERCIAL') {
    return {
      titulo: `Liberação Comercial Recusada: ${emp}`,
      descricao: det || 'Condição comercial recusada pelo gestor.',
      icone: 'cancel',
      cor: '#E03E1A',
      fundo: '#FBEAE6',
      badge: 'Recusa Comercial',
      rota: '/approvals',
      prioridadeAlta: true
    };
  }

  if (acao === 'APROVACAO_FINANCEIRA') {
    return {
      titulo: `Venda Aprovada (Financeiro): ${emp}`,
      descricao: det || 'Crédito e pagamento validados.',
      icone: 'check_circle',
      cor: '#1A5E42',
      fundo: '#EBF2EE',
      badge: 'Venda Aprovada',
      rota: '/approvals',
      prioridadeAlta: true
    };
  }

  if (acao === 'APROVACAO_RESSALVA_FINANCEIRA') {
    return {
      titulo: `Aprovada c/ Ressalva: ${emp}`,
      descricao: det || 'Financeiro aprovou com condição especial.',
      icone: 'warning',
      cor: '#C97A10',
      fundo: '#FDF5E6',
      badge: 'Com Ressalva',
      rota: '/approvals',
      prioridadeAlta: true
    };
  }

  if (acao === 'DEVOLUCAO_AJUSTE') {
    return {
      titulo: `Ajuste Solicitado: ${emp}`,
      descricao: det || 'Proposta devolvida para ajuste na mesa.',
      icone: 'reply',
      cor: '#C97A10',
      fundo: '#FDF5E6',
      badge: 'Ajuste na Mesa',
      rota: '/interviews',
      prioridadeAlta: true
    };
  }

  if (acao === 'RECUSA_FINANCEIRA') {
    return {
      titulo: `Recusada pelo Financeiro: ${emp}`,
      descricao: det || 'Proposta negada na análise financeira/Serasa.',
      icone: 'block',
      cor: '#C8281E',
      fundo: '#FBE9E7',
      badge: 'Recusada Fin.',
      rota: '/approvals',
      prioridadeAlta: true
    };
  }

  if (acao === 'ALMOCO_PAGO') {
    return {
      titulo: `Almoço Pago Validado: ${emp}`,
      descricao: det || 'Check-in de almoço pago (R$ 1.000) confirmado.',
      icone: 'payments',
      cor: '#1A5E42',
      fundo: '#EBF2EE',
      badge: 'Almoço Pago',
      rota: '/lunch',
      prioridadeAlta: false
    };
  }

  if (acao === 'CORTESIA_ALMOCO') {
    return {
      titulo: `Cortesia de Almoço: ${emp}`,
      descricao: det || 'Cortesia de almoço autorizada.',
      icone: 'redeem',
      cor: '#C97A10',
      fundo: '#FDF5E6',
      badge: 'Cortesia',
      rota: '/lunch',
      prioridadeAlta: false
    };
  }

  if (acao === 'ATENDIMENTO_SEM_ALMOCO') {
    return {
      titulo: `Atendimento Sem Almoço: ${emp}`,
      descricao: det || 'Liberado para atendimento direto na mesa.',
      icone: 'event_seat',
      cor: '#5F5C55',
      fundo: '#E9E6DD',
      badge: 'Sem Almoço',
      rota: '/lunch',
      prioridadeAlta: false
    };
  }

  if (acao === 'CHECKIN_GIANTS') {
    return {
      titulo: `Check-in Membro GIANTS: ${emp}`,
      descricao: det || 'Presença GIANTS confirmada.',
      icone: 'workspace_premium',
      cor: '#141413',
      fundo: '#E9E6DD',
      badge: 'GIANTS',
      rota: '/companies',
      prioridadeAlta: false
    };
  }

  if (acao === 'ALOCACAO_MESA') {
    return {
      titulo: `Alocação em Mesa: ${emp}`,
      descricao: det || 'Participante posicionado na mesa do salão.',
      icone: 'table_restaurant',
      cor: '#141413',
      fundo: '#E9E6DD',
      badge: 'Em Mesa',
      rota: '/lunch',
      prioridadeAlta: false
    };
  }

  if (acao === 'DECISAO_FUTURA') {
    return {
      titulo: `Decisão Futura (Follow-up): ${emp}`,
      descricao: det || 'Desfecho registrado para retomada posterior.',
      icone: 'schedule',
      cor: '#C97A10',
      fundo: '#FDF5E6',
      badge: 'Decisão Futura',
      rota: '/interviews',
      prioridadeAlta: false
    };
  }

  if (acao === 'NAO_FECHOU') {
    return {
      titulo: `Encerrado Sem Venda: ${emp}`,
      descricao: det || 'Atendimento concluído sem fechamento.',
      icone: 'do_not_disturb_on',
      cor: '#8C877C',
      fundo: '#F3F2EE',
      badge: 'Não Fechou',
      rota: '/interviews',
      prioridadeAlta: false
    };
  }

  if (acao === 'REABERTURA_FICHA' || acao === 'REABERTURA_FICHA_ADMIN') {
    const isAdminReab = acao === 'REABERTURA_FICHA_ADMIN';
    return {
      titulo: `${isAdminReab ? 'Reabertura Administrativa' : 'Ficha Reaberta'}: ${emp}`,
      descricao: det || 'Ficha reaberta para novo atendimento.',
      icone: 'lock_open',
      cor: isAdminReab ? '#C8281E' : '#E03E1A',
      fundo: isAdminReab ? '#FBE9E7' : '#FBEAE6',
      badge: isAdminReab ? 'Reabertura Admin' : 'Reaberta',
      rota: ev.ficha_id ? `/interviews/${ev.ficha_id}/edit` : '/interviews',
      prioridadeAlta: false
    };
  }

  if (acao === 'LIBERACAO_MESAS_GIANTS') {
    return {
      titulo: ev.empresa ? `Liberação Mesas GIANTS: ${ev.empresa}` : 'Liberação em Lote: Mesas GIANTS',
      descricao: det || 'Assentos liberados para entrevistas comerciais.',
      icone: 'logout',
      cor: '#C97A10',
      fundo: '#FDF5E6',
      badge: 'Pós-Almoço',
      rota: '/lunch',
      prioridadeAlta: false
    };
  }

  if (acao === 'IMPORTAR_BASE_TURMA') {
    return {
      titulo: 'Base de Participantes Importada',
      descricao: det || 'Carga de participantes sincronizada na turma.',
      icone: 'upload_file',
      cor: '#1A5E42',
      fundo: '#EBF2EE',
      badge: 'Carga de Base',
      rota: '/admin/cohorts',
      prioridadeAlta: false
    };
  }

  if (acao === 'ZERAR_MESAS_TURMA') {
    return {
      titulo: 'Salão de Mesas Zerado',
      descricao: det || 'Mesas removidas e participantes desvinculados.',
      icone: 'restart_alt',
      cor: '#E03E1A',
      fundo: '#FBEAE6',
      badge: 'Reset Salão',
      rota: '/lunch',
      prioridadeAlta: false
    };
  }

  if (acao === 'EDICAO_CASHBACK') {
    return {
      titulo: `Cashback Atualizado: ${emp}`,
      descricao: det || 'Saldo de cashback ajustado para a empresa.',
      icone: 'savings',
      cor: '#1A5E42',
      fundo: '#EBF2EE',
      badge: 'Cashback',
      rota: '/cashback',
      prioridadeAlta: false
    };
  }

  const acaoFormatada = acao
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (l) => l.toUpperCase());

  return {
    titulo: temAlvo ? `${acaoFormatada}: ${emp}` : acaoFormatada,
    descricao: det || `Registrado por ${ev.usuario_nome || 'Operador'}`,
    icone: 'notifications',
    cor: '#8C877C',
    fundo: '#F3F2EE',
    badge: 'Movimentação',
    rota: '/war-room',
    prioridadeAlta: false
  };
};

export const tempoRelativo = (iso) => {
  if (!iso) return '';
  const diffSeg = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSeg < 60) return 'agora mesmo';
  const min = Math.floor(diffSeg / 60);
  if (min < 60) return `há ${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `há ${hrs}h`;
  return new Date(iso).toLocaleDateString('pt-BR');
};

const tocarBeepSuave = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch (_) {}
};

export default function NotificationBell() {
  const navigate = useNavigate();
  const { turmaSelecionada } = useTurma();
  const sessao = obterSessao();
  const usuarioId = sessao?.usuario?.id || 'anon';
  const papel = String(sessao?.usuario?.papel || sessao?.papel || 'ADMIN').toUpperCase();

  const storageKeyLimpoAte = `notif_limpo_ate_${usuarioId}_${turmaSelecionada || '0'}`;
  const storageKeyDispensados = `notif_dispensados_${usuarioId}_${turmaSelecionada || '0'}`;
  const storageKeySom = `notif_som_ativo_${usuarioId}`;

  const [aberto, setAberto] = useState(false);
  const [verHistorico, setVerHistorico] = useState(false);
  const [eventos, setEventos] = useState([]);
  const [resumo, setResumo] = useState({ pendentes_comercial: 0, pendentes_financeiro: 0 });
  const [limpoAteId, setLimpoAteId] = useState(() => Number(localStorage.getItem(storageKeyLimpoAte) || 0));
  const [idsDispensados, setIdsDispensados] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKeyDispensados);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.map(Number) : [];
    } catch (_) {
      return [];
    }
  });
  const [somAtivo, setSomAtivo] = useState(() => localStorage.getItem(storageKeySom) !== 'false');
  const [toastAtivo, setToastAtivo] = useState(null);

  const maiorIdConhecidoRef = useRef(null);
  const dropdownRef = useRef(null);

  useEffect(() => {
    setLimpoAteId(Number(localStorage.getItem(storageKeyLimpoAte) || 0));
    try {
      const raw = localStorage.getItem(storageKeyDispensados);
      const arr = raw ? JSON.parse(raw) : [];
      setIdsDispensados(Array.isArray(arr) ? arr.map(Number) : []);
    } catch (_) {
      setIdsDispensados([]);
    }
    setVerHistorico(false);
    maiorIdConhecidoRef.current = null;
  }, [storageKeyLimpoAte, storageKeyDispensados]);

  const buscarNotificacoes = useCallback(async () => {
    if (!turmaSelecionada) return;
    try {
      const res = await api.get(`/notificacoes?turmaId=${turmaSelecionada}`);
      const lista = Array.isArray(res?.eventos) ? res.eventos : [];
      setEventos(lista);
      if (res?.resumo) setResumo(res.resumo);

      if (lista.length > 0) {
        const maiorAtual = lista.reduce((acc, e) => Math.max(acc, Number(e.id || 0)), 0);
        if (maiorIdConhecidoRef.current === null) {
          maiorIdConhecidoRef.current = maiorAtual;
        } else if (maiorAtual > maiorIdConhecidoRef.current) {
          const novos = lista.filter((e) => Number(e.id) > maiorIdConhecidoRef.current);
          maiorIdConhecidoRef.current = maiorAtual;

          const maisRecente = novos[0];
          if (maisRecente) {
            const info = formatarEventoAoVivo(maisRecente);
            if (['APROVADOR', 'ADMIN'].includes(papel) || (!info.somenteGestor && (papel === 'FINANCEIRO' || info.prioridadeAlta))) {
              setToastAtivo({ id: maisRecente.id, ...info, autor: maisRecente.usuario_nome });
              if (somAtivo && info.prioridadeAlta) tocarBeepSuave();
            }
          }
        }
      }
    } catch (_) {}
  }, [turmaSelecionada, papel, somAtivo]);

  useEffect(() => {
    buscarNotificacoes();
    const onRealtime = () => buscarNotificacoes();
    window.addEventListener('giants:realtime-sync', onRealtime);
    const timer = setInterval(buscarNotificacoes, 30000);
    return () => {
      window.removeEventListener('giants:realtime-sync', onRealtime);
      clearInterval(timer);
    };
  }, [buscarNotificacoes]);

  useEffect(() => {
    if (!toastAtivo) return;
    const t = setTimeout(() => setToastAtivo(null), 8500);
    return () => clearTimeout(t);
  }, [toastAtivo]);

  useEffect(() => {
    const aoClicarFora = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setAberto(false);
      }
    };
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, []);

  const setDispensados = new Set(idsDispensados);
  const eventosNaoLidos = eventos.filter(
    (e) => Number(e.id || 0) > limpoAteId && !setDispensados.has(Number(e.id || 0))
  );
  const naoLidas = eventosNaoLidos.length;
  const listaExibida = verHistorico ? eventos : eventosNaoLidos;

  const dispensarNotificacao = (idEv) => {
    const numId = Number(idEv || 0);
    if (!numId) return;
    setIdsDispensados((prev) => {
      if (prev.includes(numId)) return prev;
      const prox = [...prev, numId].slice(-300);
      localStorage.setItem(storageKeyDispensados, JSON.stringify(prox));
      return prox;
    });
  };

  const marcarTodasComoLidas = () => {
    const maxId = eventos.reduce((acc, e) => Math.max(acc, Number(e.id || 0)), limpoAteId);
    setLimpoAteId(maxId);
    localStorage.setItem(storageKeyLimpoAte, String(maxId));
    setIdsDispensados([]);
    localStorage.removeItem(storageKeyDispensados);
    setVerHistorico(false);
  };

  const alternarSom = () => {
    const novo = !somAtivo;
    setSomAtivo(novo);
    localStorage.setItem(storageKeySom, String(novo));
    if (novo) tocarBeepSuave();
  };

  const pendComercial = Number(resumo.pendentes_comercial || 0);
  const pendFinanceiro = Number(resumo.pendentes_financeiro || 0);
  const corIconeToast = toastAtivo && ['#141413', '#0f172a', '#1e293b'].includes(String(toastAtivo.cor || '').toLowerCase())
    ? '#F3F2EE'
    : (toastAtivo?.cor || '#E03E1A');

  return (
    <>
      <div ref={dropdownRef} style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          type="button"
          onClick={() => setAberto((prev) => !prev)}
          title="Notificações & Movimentações Ao Vivo da Turma"
          aria-label="Notificações"
          style={{
            position: 'relative',
            width: '38px',
            height: '38px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: aberto ? '#E9E6DD' : '#FAF9F5',
            border: '1px solid #141413',
            borderRadius: '0px',
            color: naoLidas > 0 ? '#E03E1A' : '#141413',
            cursor: 'pointer',
            padding: 0
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '1.2rem' }}>
            {naoLidas > 0 ? 'notifications_active' : 'notifications'}
          </span>
          {naoLidas > 0 && (
            <span
              style={{
                position: 'absolute',
                top: '-6px',
                right: '-6px',
                minWidth: '18px',
                height: '18px',
                padding: '0 4px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#E03E1A',
                color: '#FFFFFF',
                border: '1px solid #141413',
                borderRadius: '0px',
                fontFamily: 'var(--font-mono)',
                fontSize: '10px',
                fontWeight: 600,
                lineHeight: 1,
                fontVariantNumeric: 'tabular-nums'
              }}
            >
              {naoLidas > 9 ? '9+' : naoLidas}
            </span>
          )}
        </button>

        {aberto && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              width: 'min(420px, calc(100vw - 24px))',
              background: '#FAF9F5',
              border: '1px solid #141413',
              borderRadius: '0px',
              zIndex: 60,
              overflow: 'hidden'
            }}
          >
            {/* CABEÇALHO OBSIDIANA */}
            <div style={{ background: '#141413', color: '#F3F2EE', padding: '0.8rem 0.95rem', borderBottom: '1px solid #141413' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#F3F2EE' }}>
                  <span style={{ color: '#E03E1A' }}>//</span> Atividade Ao Vivo
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={alternarSom}
                    title={somAtivo ? 'Silenciar alertas sonoros' : 'Ativar alertas sonoros'}
                    style={{
                      width: '26px',
                      height: '26px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: somAtivo ? '#2C2C29' : '#141413',
                      border: `1px solid ${somAtivo ? '#F3F2EE' : '#2C2C29'}`,
                      borderRadius: '0px',
                      color: somAtivo ? '#F3F2EE' : '#8C877C',
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '0.95rem' }}>
                      {somAtivo ? 'volume_up' : 'volume_off'}
                    </span>
                  </button>

                  {eventos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVerHistorico((v) => !v)}
                      style={{
                        background: verHistorico ? '#F3F2EE' : 'transparent',
                        color: verHistorico ? '#141413' : '#F3F2EE',
                        border: '1px solid #2C2C29',
                        borderRadius: '0px',
                        padding: '0.28rem 0.5rem',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '10px',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        cursor: 'pointer',
                        fontVariantNumeric: 'tabular-nums'
                      }}
                    >
                      {verHistorico ? 'Não lidas' : `Histórico (${eventos.length})`}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={naoLidas === 0}
                    onClick={marcarTodasComoLidas}
                    style={{
                      background: naoLidas > 0 ? '#E03E1A' : '#1C1B19',
                      color: naoLidas > 0 ? '#FFFFFF' : '#5F5C55',
                      border: `1px solid ${naoLidas > 0 ? '#E03E1A' : '#2C2C29'}`,
                      borderRadius: '0px',
                      padding: '0.28rem 0.52rem',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '10px',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      cursor: naoLidas > 0 ? 'pointer' : 'not-allowed'
                    }}
                  >
                    Ler todas
                  </button>
                </div>
              </div>
            </div>

            {/* FAIXA DE FILAS / ALÇADAS (HAIRLINE GRID) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: papel !== 'FINANCEIRO' ? '1fr 1fr' : '1fr',
                gap: '1px',
                background: '#D4D0C7',
                borderBottom: '1px solid #141413'
              }}
            >
              {papel !== 'FINANCEIRO' && (
                <button
                  type="button"
                  onClick={() => { setAberto(false); navigate('/approvals'); }}
                  style={{
                    background: pendComercial > 0 ? '#FDF5E6' : '#F3F2EE',
                    border: 'none',
                    borderRadius: '0px',
                    padding: '0.6rem 0.8rem',
                    textAlign: 'left',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#5F5C55' }}>
                    01 / Gestor Comercial
                  </div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', fontWeight: 600, color: pendComercial > 0 ? '#C97A10' : '#141413', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                    {pendComercial} pendente(s)
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => { setAberto(false); navigate('/approvals'); }}
                style={{
                  background: pendFinanceiro > 0 ? '#FBEAE6' : '#F3F2EE',
                  border: 'none',
                  borderRadius: '0px',
                  padding: '0.6rem 0.8rem',
                  textAlign: 'left',
                  cursor: 'pointer'
                }}
              >
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#5F5C55' }}>
                  {papel === 'FINANCEIRO' ? 'Fila Financeiro' : '02 / Fila Financeiro'}
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', fontWeight: 600, color: pendFinanceiro > 0 ? '#E03E1A' : '#141413', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                  {pendFinanceiro} pendente(s)
                </div>
              </button>
            </div>

            {/* LISTA DE NOTIFICAÇÕES (LEDGER) */}
            <div style={{ maxHeight: '380px', overflowY: 'auto', background: '#FAF9F5' }}>
              {listaExibida.length === 0 ? (
                <div style={{ padding: '1.6rem 1.1rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem', textAlign: 'center' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#5F5C55' }}>
                    {eventos.length === 0
                      ? 'Nenhuma movimentação registrada nesta turma ainda.'
                      : 'Tudo em dia. Nenhuma notificação não lida.'}
                  </span>
                  {eventos.length > 0 && !verHistorico && (
                    <button
                      type="button"
                      onClick={() => setVerHistorico(true)}
                      className="v-btn-secondary"
                      style={{ padding: '0.36rem 0.7rem', fontSize: '10.5px' }}
                    >
                      Ver histórico ({eventos.length})
                    </button>
                  )}
                </div>
              ) : (
                listaExibida.map((ev) => {
                  const info = formatarEventoAoVivo(ev);
                  const jaLida = Number(ev.id || 0) <= limpoAteId || setDispensados.has(Number(ev.id || 0));
                  return (
                    <div
                      key={ev.id}
                      onClick={() => {
                        dispensarNotificacao(ev.id);
                        setAberto(false);
                        navigate(papel === 'FINANCEIRO' && (info.rota === '/lunch' || info.rota.startsWith('/interviews')) ? '/companies' : info.rota);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '0.65rem',
                        padding: '0.75rem 0.9rem',
                        borderBottom: '1px solid #D4D0C7',
                        borderLeft: jaLida ? '3px solid transparent' : '3px solid #E03E1A',
                        background: jaLida ? '#FAF9F5' : '#F3F2EE',
                        cursor: 'pointer'
                      }}
                    >
                      <div
                        style={{
                          width: '28px',
                          height: '28px',
                          minWidth: '28px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: info.fundo,
                          border: '1px solid #D4D0C7',
                          borderLeft: `3px solid ${info.cor}`,
                          color: info.cor,
                          borderRadius: '0px',
                          marginTop: '1px'
                        }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '1rem' }}>
                          {info.icone}
                        </span>
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.45rem' }}>
                          <div style={{ fontFamily: 'var(--font-display)', fontSize: '12.5px', fontWeight: jaLida ? 600 : 700, color: '#141413', lineHeight: 1.28 }}>
                            {info.titulo}
                          </div>
                          {!jaLida && (
                            <span
                              title="Não lida"
                              style={{
                                width: '6px',
                                height: '6px',
                                minWidth: '6px',
                                background: '#E03E1A',
                                borderRadius: '0px',
                                marginTop: '5px'
                              }}
                            />
                          )}
                        </div>

                        <div style={{ fontSize: '11.5px', color: '#5F5C55', marginTop: '2px', lineHeight: 1.32 }}>
                          {info.descricao}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#5F5C55', fontVariantNumeric: 'tabular-nums' }}>
                            {ev.usuario_nome ? `${ev.usuario_nome} · ` : ''}{tempoRelativo(ev.created_at)}
                          </span>
                          <span
                            style={{
                              fontFamily: 'var(--font-mono)',
                              fontSize: '9.5px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '0.12rem 0.36rem',
                              background: info.fundo,
                              border: '1px solid #D4D0C7',
                              color: info.cor,
                              borderRadius: '0px'
                            }}
                          >
                            {info.badge}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* TOAST EDITORIAL (bottom-5 right-5, #141413, borda esquerda 3px #E03E1A) */}
      {toastAtivo && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            width: 'calc(100vw - 40px)',
            maxWidth: '380px',
            background: '#141413',
            color: '#F3F2EE',
            border: '1px solid #2C2C29',
            borderLeft: '3px solid #E03E1A',
            borderRadius: '0px',
            padding: '0.9rem 1rem',
            zIndex: 9999,
            animation: 'toastSlideIn 0.16s ease-out'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.6rem' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', minWidth: 0, flex: 1 }}>
              <span className="material-symbols-outlined" style={{ fontSize: '1.1rem', color: corIconeToast, marginTop: '1px', flexShrink: 0 }}>
                {toastAtivo.icone}
              </span>
              <span style={{ fontFamily: 'var(--font-display)', fontSize: '13.5px', fontWeight: 700, color: '#F3F2EE', lineHeight: 1.25 }}>
                {toastAtivo.titulo}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setToastAtivo(null)}
              aria-label="Fechar notificação"
              style={{
                width: '24px',
                height: '24px',
                minWidth: '24px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'transparent',
                border: '1px solid #2C2C29',
                borderRadius: '0px',
                color: '#F3F2EE',
                cursor: 'pointer',
                padding: 0
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '0.95rem' }}>close</span>
            </button>
          </div>

          <div style={{ fontSize: '12px', color: '#CFCBC2', marginTop: '0.45rem', lineHeight: 1.38 }}>
            {toastAtivo.descricao}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem', paddingTop: '0.6rem', borderTop: '1px solid #2C2C29' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#8C877C' }}>
              {toastAtivo.badge || 'Evento ao vivo'}
            </span>
            <button
              type="button"
              onClick={() => {
                dispensarNotificacao(toastAtivo.id);
                const rawRota = toastAtivo.rota || '/approvals';
                const rota = papel === 'FINANCEIRO' && (rawRota === '/lunch' || rawRota.startsWith('/interviews')) ? '/companies' : rawRota;
                setToastAtivo(null);
                navigate(rota);
              }}
              className="v-btn-secondary-dark"
              style={{ padding: '0.32rem 0.68rem', fontSize: '10px' }}
            >
              Acompanhar →
            </button>
          </div>
        </div>
      )}
    </>
  );
}
