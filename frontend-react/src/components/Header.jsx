import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTurma } from '../context/TurmaContext';
import { useMenu } from '../context/MenuContext';
import NotificationBell from './NotificationBell';
import CommandPalette from './CommandPalette';

export default function Header() {
  const navigate = useNavigate();
  const { toggleMenu } = useMenu();
  const { turmasVisiveis, turmaSelecionada, turmaAtual, turmaEncerrada, isAdmin, mudarTurma, carregandoTurmas } = useTurma();
  const [esconderModoTv, setEsconderModoTv] = React.useState(
    () => new URLSearchParams(window.location.search).get('tv') === '1'
  );
  const [paletaAberta, setPaletaAberta] = React.useState(false);

  React.useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletaAberta((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  React.useEffect(() => {
    const onTvMode = (e) => setEsconderModoTv(Boolean(e.detail));
    window.addEventListener('warroom-tv-mode', onTvMode);
    return () => window.removeEventListener('warroom-tv-mode', onTvMode);
  }, []);

  if (esconderModoTv) return null;

  return (
    <header className="v-masthead"
      style={{
        background: '#F3F2EE',
        borderBottom: turmaEncerrada ? '2px solid #C97A10' : '1px solid #141413',
        padding: '0.68rem 1.5rem',
        minHeight: '68px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.85rem',
        flexWrap: 'wrap',
        position: 'sticky',
        top: 0,
        zIndex: 40,
        boxShadow: 'none'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', minWidth: 0, flex: '1 1 320px' }}>
        <button
          className="hamburger-btn"
          onClick={toggleMenu}
          title="Menu Principal"
          style={{
            borderRadius: 0,
            border: '1px solid #141413',
            background: '#F3F2EE',
            color: '#141413'
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '1.35rem' }}>menu</span>
        </button>

        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.66rem',
            fontWeight: 600,
            color: '#5F5C55',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            whiteSpace: 'nowrap'
          }}
        >
          <span style={{ color: '#E03E1A' }}>//</span> Turma Operacional
        </span>

        <select
          value={String(turmaSelecionada || '')}
          title={turmaAtual ? ((turmaAtual.codigo ? '[' + turmaAtual.codigo + '] ' : '') + (turmaAtual.nome || '')) : ''}
          onChange={(e) => mudarTurma(e.target.value)}
          disabled={carregandoTurmas || turmasVisiveis.length === 0}
          style={{
            padding: '0.45rem 0.75rem',
            borderRadius: 0,
            border: turmaEncerrada ? '1px solid #C97A10' : '1px solid #141413',
            background: turmaEncerrada ? '#FDF5E6' : '#F3F2EE',
            color: '#141413',
            fontFamily: "'Space Grotesk', system-ui, sans-serif",
            fontWeight: 600,
            fontSize: '0.84rem',
            outline: 'none',
            cursor: 'pointer',
            minWidth: 'min(200px, 100%)',
            maxWidth: '560px',
            flex: '1 1 200px'
          }}
        >
          {turmasVisiveis.map((t) => (
            <option key={t.id} value={String(t.id)}>
              {t.ativa ? '● ' : '○ [ENCERRADA] '}
              {t.codigo ? `[${t.codigo}] ` : ''}
              {t.nome}
            </option>
          ))}
        </select>

        {turmaEncerrada && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: '#FDF5E6',
              border: '1px solid #C97A10',
              borderLeft: '3px solid #C97A10',
              color: '#8A5208',
              padding: '0.32rem 0.65rem',
              borderRadius: 0,
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.67rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}
          >
            <span>Turma desativada · Somente consulta</span>
            {isAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admin/cohorts')}
                style={{
                  background: '#141413',
                  color: '#FAF9F5',
                  border: '1px solid #141413',
                  padding: '0.18rem 0.45rem',
                  borderRadius: 0,
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: '0.64rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  cursor: 'pointer'
                }}
              >
                Gerenciar
              </button>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setPaletaAberta(true)}
          title="Busca global rápida (Ctrl + K)"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            background: '#F3F2EE',
            border: '1px solid #D4D0C7',
            borderRadius: 0,
            padding: '0.38rem 0.7rem',
            color: '#141413',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.7rem',
            fontWeight: 500,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            cursor: 'pointer'
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '1rem', color: '#E03E1A' }}>search</span>
          <span>Buscar</span>
          <kbd
            style={{
              background: '#FAF9F5',
              border: '1px solid #D4D0C7',
              borderRadius: 0,
              padding: '0.06rem 0.35rem',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.64rem',
              fontWeight: 600,
              color: '#5F5C55'
            }}
          >
            Ctrl+K
          </kbd>
        </button>

        <NotificationBell />

        {turmaAtual?.codigo && (
          <span
            style={{
              background: '#FBEAE6',
              color: '#E03E1A',
              border: '1px solid #E03E1A',
              padding: '0.28rem 0.55rem',
              borderRadius: 0,
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.67rem',
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0.05em',
              textTransform: 'uppercase'
            }}
          >
            ID #{turmaAtual.id}
          </span>
        )}

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            background: turmaEncerrada ? '#FDF5E6' : '#EBF2EE',
            border: turmaEncerrada ? '1px solid #C97A10' : '1px solid #1A5E42',
            color: turmaEncerrada ? '#8A5208' : '#1A5E42',
            padding: '0.28rem 0.6rem',
            borderRadius: 0,
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.67rem',
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase'
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: '6px',
              height: '6px',
              background: turmaEncerrada ? '#C97A10' : '#1A5E42'
            }}
          />
          {turmaEncerrada ? 'Somente Consulta' : 'Turma Ativa'}
        </span>
      </div>
      <CommandPalette aberto={paletaAberta} aoFechar={() => setPaletaAberta(false)} />
    </header>
  );
}