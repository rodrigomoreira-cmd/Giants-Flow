import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { salvarSessao, limparSessaoLocal } from '../lib/session';

const DOMINIO_PERMITIDO = '@grupoacelerador.com.br';
const AUTH_CHANNEL = 'giants_oauth_channel';

async function sincronizarPerfilGoogle(session) {
  const email = String(session?.user?.email || '').trim().toLowerCase();
  if (!email.endsWith(DOMINIO_PERMITIDO)) {
    await supabase.auth.signOut();
    limparSessaoLocal();
    throw new Error('Acesso restrito exclusivamente a colaboradores @grupoacelerador.com.br.');
  }

  const { data: perfil, error: perfilErr } = await supabase
    .from('usuarios')
    .select('id, nome, email, papel, ativo')
    .ilike('email', email)
    .maybeSingle();

  if (perfilErr || !perfil || perfil.ativo === false) {
    await supabase.auth.signOut();
    limparSessaoLocal();
    throw new Error('Seu e-mail corporativo ainda não está habilitado ou está inativo no GIANTS Flow.');
  }

  const papelFinal = String(perfil.papel || 'USER').toUpperCase();
  const sessao = {
    token: session.access_token,
    expiresAt: session.expires_at ? session.expires_at * 1000 : null,
    nome: perfil.nome || session.user.user_metadata?.full_name || email,
    email: perfil.email,
    avatar: session.user.user_metadata?.avatar_url || null,
    papel: papelFinal,
    usuario: {
      id: perfil.id,
      nome: perfil.nome,
      email: perfil.email,
      papel: papelFinal,
      ativo: true
    }
  };

  return salvarSessao(sessao);
}

function notificarJanelaPrincipal(payload) {
  try {
    const bc = new BroadcastChannel(AUTH_CHANNEL);
    bc.postMessage(payload);
    bc.close();
  } catch {
    // Fallback via storage event
  }
  try {
    localStorage.setItem(AUTH_CHANNEL, JSON.stringify({ ...payload, ts: Date.now() }));
    localStorage.removeItem(AUTH_CHANNEL);
  } catch {
    // Ignora
  }
}

export function AuthCallbackPopup() {
  const [concluido, setConcluido] = useState(false);

  useEffect(() => {
    let finalizado = false;

    const concluirEFechar = (session) => {
      if (finalizado || !session) return;
      finalizado = true;
      notificarJanelaPrincipal({
        type: 'GIANTS_OAUTH_SUCCESS',
        access_token: session.access_token,
        refresh_token: session.refresh_token
      });
      setConcluido(true);
      window.close();
    };

    const finalizarPopup = async () => {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const queryParams = new URLSearchParams(window.location.search);
      const oauthError = queryParams.get('error_description') || hashParams.get('error_description');

      if (oauthError) {
        const msg = decodeURIComponent(oauthError.replace(/\+/g, ' '));
        notificarJanelaPrincipal({ type: 'GIANTS_OAUTH_ERROR', error: msg });
        setConcluido(true);
        window.close();
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (data?.session) {
        concluirEFechar(data.session);
      }
    };

    finalizarPopup();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
        concluirEFechar(session);
      }
    });

    return () => sub?.subscription?.unsubscribe();
  }, []);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        height: '100vh',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#F3F2EE',
        fontFamily: "'Space Grotesk', system-ui, sans-serif",
        color: '#141413',
        padding: '1.5rem',
        textAlign: 'center'
      }}
    >
      <div
        style={{
          background: '#FAF9F5',
          border: '1px solid #141413',
          borderTop: '4px solid #E03E1A',
          padding: '2rem 1.75rem',
          maxWidth: '380px',
          width: '100%'
        }}
      >
        <div
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.64rem',
            fontWeight: 600,
            color: '#5F5C55',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            marginBottom: '0.75rem'
          }}
        >
          <span style={{ color: '#E03E1A' }}>//</span> Autenticação OAuth
        </div>
        <div style={{ fontSize: '0.94rem', fontWeight: 500, lineHeight: 1.5, marginBottom: concluido ? '1.25rem' : 0 }}>
          {concluido ? 'Autenticação concluída. Você já pode fechar esta janela.' : 'Concluindo autenticação corporativa...'}
        </div>
        {concluido && (
          <button
            type="button"
            onClick={() => window.close()}
            style={{
              background: '#141413',
              color: '#FAF9F5',
              border: '1px solid #141413',
              padding: '0.62rem 1.2rem',
              borderRadius: 0,
              cursor: 'pointer',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: '0.7rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.06em'
            }}
          >
            Fechar janela
          </button>
        )}
      </div>
    </div>
  );
}

export default function Login() {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    let ativo = true;
    let processando = false;
    let retornoSucessoRecebido = false;

    const processarSessao = async (session) => {
      if (!session || !ativo || processando) return;
      processando = true;
      setCarregando(true);
      setErro('');
      try {
        await sincronizarPerfilGoogle(session);
        if (ativo) navigate('/home', { replace: true });
      } catch (err) {
        processando = false;
        if (ativo) setErro(err.message);
      } finally {
        if (ativo) setCarregando(false);
      }
    };

    const lidarComRetornoAuth = async (msg) => {
      if (!msg || !ativo) return;
      if (msg.type === 'GIANTS_OAUTH_ERROR') {
        setErro(msg.error || 'Falha na autenticação com o Google.');
        setCarregando(false);
      } else if (msg.type === 'GIANTS_OAUTH_SUCCESS') {
        if (retornoSucessoRecebido || processando) return;
        retornoSucessoRecebido = true;
        setCarregando(true);
        const { data: atual } = await supabase.auth.getSession();
        if (atual?.session?.access_token === msg.access_token) {
          await processarSessao(atual.session);
          return;
        }
        const { data, error } = await supabase.auth.setSession({
          access_token: msg.access_token,
          refresh_token: msg.refresh_token
        });
        if (error) {
          retornoSucessoRecebido = false;
          setErro(error.message);
          setCarregando(false);
        } else if (data?.session) {
          await processarSessao(data.session);
        } else {
          retornoSucessoRecebido = false;
          setCarregando(false);
        }
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) processarSessao(data.session);
    });

    let bc = null;
    try {
      bc = new BroadcastChannel(AUTH_CHANNEL);
      bc.onmessage = (e) => lidarComRetornoAuth(e.data);
    } catch {
      // Navegador sem BroadcastChannel usa storage event
    }

    const onStorage = (e) => {
      if (e.key && e.key.startsWith('sb-') && e.key.endsWith('-auth-token') && e.newValue) {
        supabase.auth.getSession().then(({ data }) => {
          if (data?.session) processarSessao(data.session);
        });
      }
      if (e.key === AUTH_CHANNEL && e.newValue) {
        try {
          lidarComRetornoAuth(JSON.parse(e.newValue));
        } catch {
          // Ignora JSON inválido
        }
      }
    };

    // Caso o usuário feche o modal manualmente e volte o foco para a janela principal
    const onWindowFocus = () => {
      setTimeout(async () => {
        if (!ativo) return;
        const { data } = await supabase.auth.getSession();
        if (data?.session) {
          await processarSessao(data.session);
        } else {
          setCarregando(false);
        }
      }, 400);
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onWindowFocus);

    return () => {
      ativo = false;
      bc?.close();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [navigate]);

  const abrirModalGoogle = async () => {
    setCarregando(true);
    setErro('');

    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          skipBrowserRedirect: true,
          queryParams: {
            hd: 'grupoacelerador.com.br',
            prompt: 'select_account'
          }
        }
      });

      if (error || !data?.url) throw error || new Error('Não foi possível gerar a URL de login.');

      const largura = 500;
      const altura = 620;
      const left = Math.round(window.screenX + (window.outerWidth - largura) / 2);
      const top = Math.round(window.screenY + (window.outerHeight - altura) / 2);

      try { localStorage.setItem('giants_oauth_popup_ts', String(Date.now())); } catch {}

      const popup = window.open(
        data.url,
        'giants-google-oauth',
        `width=${largura},height=${altura},left=${left},top=${top},menubar=no,toolbar=no,location=yes,status=no`
      );

      if (!popup) {
        try { localStorage.removeItem('giants_oauth_popup_ts'); } catch {}
        setErro('O navegador bloqueou a janela modal de login. Permita popups para este site e tente novamente.');
        setCarregando(false);
      }
    } catch (err) {
      setErro(err.message || 'Falha ao iniciar autenticação com o Google.');
      setCarregando(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        width: '100vw',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#F3F2EE',
        padding: '1rem',
        boxSizing: 'border-box'
      }}
    >
      <div
        style={{
          background: '#FAF9F5',
          padding: '2.5rem 2.25rem',
          borderRadius: 0,
          boxShadow: 'none',
          width: '100%',
          maxWidth: '430px',
          textAlign: 'left',
          border: '1px solid #141413',
          borderTop: '4px solid #E03E1A'
        }}
      >
        <div
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.64rem',
            fontWeight: 600,
            color: '#5F5C55',
            textTransform: 'uppercase',
            letterSpacing: '0.09em',
            marginBottom: '1.25rem'
          }}
        >
          <span style={{ color: '#E03E1A' }}>//</span> Acesso Restrito · Operação
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginBottom: '1.5rem' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              background: '#141413',
              border: '1px solid #141413',
              borderRadius: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#E03E1A',
              flexShrink: 0
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '1.65rem' }}>rocket_launch</span>
          </div>
          <div>
            <h1
              style={{
                fontFamily: "'Space Grotesk', system-ui, sans-serif",
                fontSize: '1.65rem',
                color: '#141413',
                margin: 0,
                fontWeight: 700,
                letterSpacing: '-0.03em',
                lineHeight: 1.05
              }}
            >
              GIANTS<span style={{ color: '#E03E1A' }}>.</span>
            </h1>
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: '0.64rem',
                fontWeight: 500,
                color: '#5F5C55',
                textTransform: 'uppercase',
                letterSpacing: '0.08em'
              }}
            >
              Flow · Grupo Acelerador
            </span>
          </div>
        </div>

        <div style={{ borderTop: '1px solid #D4D0C7', paddingTop: '1.25rem', marginBottom: '1.5rem' }}>
          <p
            style={{
              fontFamily: "'Space Grotesk', system-ui, sans-serif",
              color: '#5F5C55',
              fontSize: '0.9rem',
              margin: 0,
              lineHeight: 1.5
            }}
          >
            Acesso exclusivo para colaboradores do domínio{' '}
            <strong style={{ color: '#141413', fontFamily: "'IBM Plex Mono', monospace", fontSize: '0.82rem' }}>
              @grupoacelerador.com.br
            </strong>
          </p>
        </div>

        {erro && (
          <div
            style={{
              background: '#FBE9E7',
              color: '#9E1F17',
              border: '1px solid #C8281E',
              borderLeft: '3px solid #C8281E',
              padding: '0.72rem 0.85rem',
              borderRadius: 0,
              fontSize: '0.82rem',
              marginBottom: '1.25rem',
              textAlign: 'left',
              lineHeight: 1.45
            }}
          >
            {erro}
          </div>
        )}

        <button
          type="button"
          onClick={abrirModalGoogle}
          disabled={carregando}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.75rem',
            background: '#141413',
            color: '#FAF9F5',
            border: '1px solid #141413',
            padding: '0.92rem 1.2rem',
            borderRadius: 0,
            fontFamily: "'Space Grotesk', system-ui, sans-serif",
            fontSize: '0.92rem',
            fontWeight: 600,
            cursor: carregando ? 'not-allowed' : 'pointer',
            opacity: carregando ? 0.72 : 1,
            boxShadow: 'none',
            transition: 'opacity 0.14s ease, background-color 0.14s ease'
          }}
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          {carregando ? 'Aguardando seleção no modal...' : 'Entrar com Google Corporativo'}
        </button>

        <div
          style={{
            marginTop: '1.5rem',
            paddingTop: '0.9rem',
            borderTop: '1px solid #D4D0C7',
            display: 'flex',
            justifyContent: 'space-between',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: '0.62rem',
            color: '#5F5C55',
            textTransform: 'uppercase',
            letterSpacing: '0.06em'
          }}
        >
          <span>Autenticação em janela segura</span>
          <span style={{ color: '#141413' }}>VÉRTICE.</span>
        </div>
      </div>
    </div>
  );
}