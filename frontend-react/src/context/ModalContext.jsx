import React, { useState, useEffect, useCallback } from 'react';

let dispararModalGlobal = null;
let dispararToastGlobal = null;

function inferirConfiguracao(mensagem, opcoes = {}, ehConfirmacao = false) {
  const texto = String(mensagem || '');
  const lower = texto.toLowerCase();

  let tipo = opcoes.tipo;
  if (!tipo) {
    if (
      lower.includes('erro') ||
      lower.includes('falha') ||
      lower.includes('não foi possível') ||
      lower.includes('excluir') ||
      lower.includes('excede') ||
      lower.includes('negativo') ||
      lower.includes('ultrapassa')
    ) {
      tipo = 'erro';
    } else if (
      !ehConfirmacao &&
      (lower.includes('sucesso') ||
        lower.includes('atualizad') ||
        lower.includes('cadastrad') ||
        lower.includes('confirmad') ||
        lower.includes('registad') ||
        lower.includes('registrad') ||
        lower.includes('alterada') ||
        lower.includes('liberad'))
    ) {
      tipo = 'sucesso';
    } else {
      tipo = 'aviso';
    }
  }

  let titulo = opcoes.titulo;
  if (!titulo) {
    if (ehConfirmacao) {
      titulo = 'Confirmação Necessária';
    } else if (tipo === 'erro') {
      titulo = 'Atenção · Não Foi Possível Concluir';
    } else if (tipo === 'sucesso') {
      titulo = 'Operação Concluída';
    } else {
      titulo = 'Aviso do Sistema';
    }
  }

  return {
    tipo,
    titulo,
    mensagem: texto,
    ehConfirmacao,
    textoConfirmar: opcoes.textoConfirmar || 'Confirmar',
    textoCancelar: opcoes.textoCancelar || 'Cancelar',
    corConfirmar: opcoes.corConfirmar || (tipo === 'erro' ? '#C8281E' : '#E03E1A')
  };
}

export function toastSistema(mensagem, tipo = 'sucesso', duracaoMs = 3200) {
  if (typeof dispararToastGlobal === 'function') {
    dispararToastGlobal({
      id: Date.now() + Math.random(),
      mensagem: String(mensagem || ''),
      tipo,
      duracaoMs
    });
  }
}

export function alertaSistema(mensagem, opcoes = {}) {
  const cfg = inferirConfiguracao(mensagem, opcoes, false);

  // Sucessos rápidos podem opcionalmente usar toast se solicitado via { toast: true }
  if (opcoes.toast && typeof dispararToastGlobal === 'function') {
    toastSistema(cfg.mensagem, cfg.tipo, opcoes.duracaoMs || 3200);
    return Promise.resolve();
  }

  if (typeof dispararModalGlobal === 'function') {
    return new Promise((resolve) => {
      dispararModalGlobal({ ...cfg, resolve });
    });
  }
  return Promise.resolve();
}

export function confirmarSistema(mensagem, opcoes = {}) {
  const cfg = inferirConfiguracao(mensagem, opcoes, true);
  if (typeof dispararModalGlobal === 'function') {
    return new Promise((resolve) => {
      dispararModalGlobal({ ...cfg, resolve });
    });
  }
  return Promise.resolve(false);
}

export function SystemModalProvider({ children }) {
  const [modalAtual, setModalAtual] = useState(null);
  const [toasts, setToasts] = useState([]);

  const removerToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    dispararModalGlobal = (dados) => setModalAtual(dados);
    dispararToastGlobal = (toast) => {
      setToasts((prev) => [...prev.slice(-3), toast]);
      setTimeout(() => {
        removerToast(toast.id);
      }, toast.duracaoMs || 3200);
    };
    return () => {
      dispararModalGlobal = null;
      dispararToastGlobal = null;
    };
  }, [removerToast]);

  const fecharComResposta = (resposta) => {
    if (modalAtual?.resolve) {
      modalAtual.resolve(resposta);
    }
    setModalAtual(null);
  };

  useEffect(() => {
    if (!modalAtual) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        fecharComResposta(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalAtual]);

  const accentCor =
    modalAtual?.tipo === 'erro'
      ? '#C8281E'
      : modalAtual?.tipo === 'sucesso'
      ? '#1F6E3D'
      : '#C97A10';

  const headerBg =
    modalAtual?.tipo === 'erro'
      ? '#FBE9E7'
      : modalAtual?.tipo === 'sucesso'
      ? '#EDF5F0'
      : '#FDF5E6';

  const headerTexto =
    modalAtual?.tipo === 'erro'
      ? '#9E1F17'
      : modalAtual?.tipo === 'sucesso'
      ? '#15502C'
      : '#8A5208';

  return (
    <>
      {children}

      {/* PILHA DE TOASTS NÃO-INTRUSIVOS (CANTO INFERIOR DIREITO) */}
      {toasts.length > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: '1.25rem',
            right: '1.25rem',
            zIndex: 10050,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            maxWidth: '380px',
            pointerEvents: 'none'
          }}
        >
          {toasts.map((t) => {
            const isErro = t.tipo === 'erro';
            const isAviso = t.tipo === 'aviso';
            return (
              <div
                key={t.id}
                onClick={() => removerToast(t.id)}
                style={{
                  pointerEvents: 'auto',
                  cursor: 'pointer',
                  background: '#141413',
                  color: '#FAF9F5',
                  border: '1px solid #141413',
                  borderLeft: `4px solid ${isErro ? '#E03E1A' : isAviso ? '#C97A10' : '#1F6E3D'}`,
                  borderRadius: 0,
                  padding: '0.72rem 0.95rem',
                  boxShadow: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  animation: 'toastSlideIn 0.16s ease-out'
                }}
              >
                <span
                  className="material-symbols-outlined"
                  style={{
                    fontSize: '1.15rem',
                    color: isErro ? '#F87171' : isAviso ? '#FBBF24' : '#4ADE80',
                    flexShrink: 0
                  }}
                >
                  {isErro ? 'error' : isAviso ? 'info' : 'check_circle'}
                </span>
                <span
                  style={{
                    fontFamily: "'Space Grotesk', system-ui, sans-serif",
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    lineHeight: 1.35
                  }}
                >
                  {t.mensagem}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL CENTRAL DE ALERTA E CONFIRMAÇÃO */}
      {modalAtual && (
        <div
          onClick={() => fecharComResposta(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(20, 20, 19, 0.62)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FAF9F5',
              borderRadius: 0,
              width: '100%',
              maxWidth: '460px',
              overflow: 'hidden',
              boxShadow: 'none',
              border: '1px solid #141413',
              borderTop: `4px solid ${accentCor}`,
              animation: 'modalScaleIn 0.14s ease-out'
            }}
          >
            <div
              style={{
                padding: '0.95rem 1.25rem',
                background: headerBg,
                borderBottom: '1px solid #141413',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span
                  className="material-symbols-outlined"
                  style={{ fontSize: '1.25rem', color: accentCor }}
                >
                  {modalAtual.tipo === 'erro'
                    ? 'error'
                    : modalAtual.tipo === 'sucesso'
                    ? 'check_circle'
                    : 'warning'}
                </span>
                <h3
                  style={{
                    margin: 0,
                    fontFamily: "'Space Grotesk', system-ui, sans-serif",
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    letterSpacing: '-0.01em',
                    color: headerTexto
                  }}
                >
                  {modalAtual.titulo}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => fecharComResposta(false)}
                aria-label="Fechar"
                style={{
                  background: '#FAF9F5',
                  border: '1px solid #141413',
                  borderRadius: 0,
                  color: '#141413',
                  cursor: 'pointer',
                  width: '26px',
                  height: '26px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: '0.78rem',
                  fontWeight: 600
                }}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                padding: '1.25rem',
                fontFamily: "'Space Grotesk', system-ui, sans-serif",
                fontSize: '0.9rem',
                color: '#141413',
                lineHeight: 1.55,
                whiteSpace: 'pre-line'
              }}
            >
              {modalAtual.mensagem}
            </div>

            <div
              style={{
                padding: '0.85rem 1.25rem',
                background: '#F3F2EE',
                borderTop: '1px solid #D8D4CB',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.55rem'
              }}
            >
              {modalAtual.ehConfirmacao ? (
                <>
                  <button
                    type="button"
                    onClick={() => fecharComResposta(false)}
                    style={{
                      background: '#FAF9F5',
                      color: '#141413',
                      border: '1px solid #141413',
                      padding: '0.52rem 1rem',
                      borderRadius: 0,
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontWeight: 600,
                      fontSize: '0.72rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      cursor: 'pointer'
                    }}
                  >
                    {modalAtual.textoCancelar}
                  </button>
                  <button
                    type="button"
                    onClick={() => fecharComResposta(true)}
                    style={{
                      background: modalAtual.corConfirmar,
                      color: '#FFFFFF',
                      border: `1px solid ${modalAtual.corConfirmar}`,
                      padding: '0.52rem 1.15rem',
                      borderRadius: 0,
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontWeight: 600,
                      fontSize: '0.72rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      cursor: 'pointer'
                    }}
                  >
                    {modalAtual.textoConfirmar}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => fecharComResposta(true)}
                  style={{
                    background: '#141413',
                    color: '#FAF9F5',
                    border: '1px solid #141413',
                    padding: '0.52rem 1.25rem',
                    borderRadius: 0,
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontWeight: 600,
                    fontSize: '0.72rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    cursor: 'pointer'
                  }}
                >
                  Entendi
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}