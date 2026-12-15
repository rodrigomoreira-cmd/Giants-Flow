import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { salvarSessao } from '../lib/session';

const DOMINIO_PERMITIDO = '@grupoacelerador.com.br';
const AUTH_CHANNEL = 'giants_oauth_channel';

async function sincronizarPerfilGoogle(session) {
  const email = String(session?.user?.email || '').trim().toLowerCase();
  if (!email.endsWith(DOMINIO_PERMITIDO)) {
    await supabase.auth.signOut();
    throw new Error('Acesso restrito exclusivamente a colaboradores @grupoacelerador.com.br.');
  }

  const { data: perfil, error: perfilErr } = await supabase
    .from('usuarios')
    .select('id, nome, email, papel, ativo')
    .ilike('email', email)
    .maybeSingle();

  if (perfilErr || !perfil || perfil.ativo === false) {
    await supabase.auth.signOut();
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', height: '100vh', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif', color: '#475569', padding: '1.5rem', textAlign: 'center' }}>
      <div>{concluido ? 'Autenticação concluída! Você já pode fechar esta janela.' : 'Concluindo autenticação corporativa...'}</div>
      {concluido && (
        <button
          type="button"
          onClick={() => window.close()}
          style={{ background: '#0f172a', color: '#fff', border: 'none', padding: '0.65rem 1.2rem', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}
        >
          Fechar janela
        </button>
      )}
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
        setCarregando(true);
        const { data, error } = await supabase.auth.setSession({
          access_token: msg.access_token,
          refresh_token: msg.refresh_token
        });
        if (error) {
          setErro(error.message);
          setCarregando(false);
        } else if (data?.session) {
          await processarSessao(data.session);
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
    <div style={{ display: 'flex', height: '100vh', width: '100vw', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: '1rem', boxSizing: 'border-box' }}>
      <div style={{ background: '#fff', padding: '3rem 2.25rem', borderRadius: '20px', boxShadow: '0 14px 35px rgba(15, 23, 42, 0.08)', width: '100%', maxWidth: '420px', textAlign: 'center', border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.25rem' }}>
          <div style={{ width: '60px', height: '60px', background: 'linear-gradient(135deg, #ff5722 0%, #ff7043 100%)', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', boxShadow: '0 6px 16px rgba(255, 87, 34, 0.32)' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '2.1rem' }}>filter_alt</span>
          </div>
        </div>

        <h1 style={{ fontSize: '1.6rem', color: '#0f172a', marginBottom: '0.4rem', fontWeight: '800', letterSpacing: '-0.02em' }}>GIANTS Flow</h1>
        <p style={{ color: '#64748b', fontSize: '0.92rem', marginBottom: '2rem', lineHeight: 1.5 }}>
          Acesso exclusivo para colaboradores<br />
          <strong style={{ color: '#334155' }}>@grupoacelerador.com.br</strong>
        </p>

        {erro && (
          <div style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', padding: '0.75rem 0.9rem', borderRadius: '10px', fontSize: '0.84rem', marginBottom: '1.25rem', textAlign: 'left', lineHeight: 1.4 }}>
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
            background: '#0f172a',
            color: '#fff',
            border: 'none',
            padding: '0.95rem 1.25rem',
            borderRadius: '12px',
            fontSize: '0.95rem',
            fontWeight: '700',
            cursor: carregando ? 'not-allowed' : 'pointer',
            opacity: carregando ? 0.75 : 1,
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.18)',
            transition: 'transform 0.15s ease, opacity 0.15s ease'
          }}
        >
          <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          {carregando ? 'Aguardando seleção no modal...' : 'Entrar com Google Corporativo'}
        </button>

        <p style={{ marginTop: '1.5rem', fontSize: '0.78rem', color: '#94a3b8' }}>
          Autenticação em janela segura • Grupo Acelerador
        </p>
      </div>
    </div>
  );
}