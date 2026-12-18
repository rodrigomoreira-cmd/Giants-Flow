# Contexto Vivo do Sistema — GIANTS Flow (`sistema-eventos`)

**Última atualização:** 2026-12-15
**Ambiente Frontend (Produção):** `https://giants-flow.acelerador.workers.dev` (Cloudflare Workers Static Assets)
**Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`)

## 1. Arquitetura e Fonte Única de Verdade
- **Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`), plano Free (500 MB disco / 5 GB egress mensal).
- **Frontend React (`frontend-react`):** Hospedado no Cloudflare Workers Static Assets (`wrangler.jsonc`), conectando diretamente ao Supabase via chave pública `anon` (`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` configuradas em *Build variables*).
- **Conexão Backend (`src/infrastructure/database/connection.js`):** Lê `process.env.DATABASE_URL` como fonte única com SSL automático e contexto RLS via `AsyncLocalStorage`.
- **Escopo Ativo:** Operação central de turmas, fichas, entrevistas, mesas, propostas, aprovações e financeiro/cashback. Integração Eduzz/Blinket removida do sistema (código, Edge Functions e banco).

## 2. Segurança, Sessão e Autenticação OAuth
- **Expiração de Sessão em Cache (`frontend-react/src/lib/session.js`):** Controle central de TTL (padrão `480` minutos, configurável via `VITE_SESSION_TTL_MINUTES`), integrado ao `Login.jsx` e `App.jsx` com `supabase.auth.signOut()` automático ao expirar.
- **Autenticação Google Corporativa (`@grupoacelerador.com.br`):**
  - Redirect URLs configuradas no Supabase Auth para `https://giants-flow.acelerador.workers.dev` e `https://giants-flow.acelerador.workers.dev/**`.
  - Rota `/auth/callback` + detector `isJanelaOAuthPopup()` via `localStorage` (`giants_oauth_popup_ts`) no `App.jsx` e `Login.jsx` para contornar a limpeza de `window.name` pelo Chrome após redirect cross-origin, garantindo fechamento do modal e sincronização imediata da janela principal.
  - Tabela `public.usuarios` com RLS habilitado (`usuarios_select_authenticated` para `SELECT` de usuários autenticados).

## 3. Otimização de Consumo e Realtime (Supabase Free)
- **Auditoria Essencial (`public.fn_registrar_auditoria`):** Registra em `log_auditoria` somente o diff JSONB dos campos alterados (`OLD` vs `NEW`), reduzindo o banco de **338 MB** para **~21 MB** (< 4,5% da cota gratuita).
- **Publicação Supabase (`supabase_realtime`):** Habilitada com `REPLICA IDENTITY FULL` em `fichas`, `propostas`, `mesas`, `turmas`.
- **Frontend React:** `<SincronizadorRealtime />` global no `App.jsx` + `useRealtimeListener` em modo silencioso nas 9 telas operacionais (`WarRoom`, `Home`, `Companies`, `CompanyDetail`, `Approvals`, `Interviews`, `InterviewDetail`, `Lunch`, `CashbackCompanies`).

## 4. Histórico de Evolução
- **[2026-12-10] Migração Supabase:** Schema recriado do zero no projeto `zipqekimxdgxxmccewlg` via Session Pooler IPv4; serviços Docker `app_sistema` e `frontend` unificados na fonte única.
- **[2026-12-10 17:43] Supabase Ativo e Containers Validados:** Dump importado via Session Pooler (`aws-0-sa-east-1.pooler.supabase.com`), Realtime habilitado e reload silencioso nas 9 telas operacionais.
- **[2026-12-10 17:43] Limpeza de Eventos Externos no Supabase:** Tabela `public.eventos_externos_participantes` truncada (~36 MB liberados), mantendo a estrutura e o foco na operação central.
- **[2026-12-10 17:46] Workflow n8n Operacional (05h):** Sincronização incremental (janela de 30 dias) de `turmas` e `fichas` para o Supabase via lote JSONB com deduplicação intra-lote e filtro `IS DISTINCT FROM`.
- **[2026-12-10 17:50] GitHub Sincronizado:** Arquivos `.bak` removidos e branch `main` sincronizada com `rodrigomoreira-cmd/Giants-Flow.git`.
- **[2026-12-15] Expiração de Sessão em Cache:** Implementado controle central em `frontend-react/src/lib/session.js` (padrão 480 min via `VITE_SESSION_TTL_MINUTES`) integrado ao `Login.jsx` e `App.jsx` com `signOut` automático no Supabase.
- **[2026-12-15] Deploy Cloudflare Workers & Ajustes Supabase:** Frontend publicado em `https://giants-flow.acelerador.workers.dev` via Workers Builds; adicionadas colunas `tipo_evento` (`DEFAULT 'INTERNO'`) e `origem_externa` em `public.turmas` (destravando `get_turmas_resumo`); habilitada policy `usuarios_select_authenticated` e perfil `ADMIN` em `public.usuarios`.
- **[2026-12-15] Correção do Callback OAuth no Modal:** Adicionada rota `/auth/callback` e detecção cross-origin via `giants_oauth_popup_ts` em `App.jsx` e `Login.jsx` para fechar o popup após o login sem duplicar a aplicação.
- **[2026-12-18] Remoção definitiva Eduzz:** Removidas Edge Functions `eduzz-blinket-webhook`, `listar-eventos-eduzz` e `sync-eduzz-evento`, rotas `/eduzz/*` e `/sincronizar-eduzz`, modal/CSV em `AdminCohorts.jsx`, `EDUZZ_EXTERNO` em `importador-base.js`, `eduzz_evento_id` em `get_turmas_resumo()` e tabela `public.eduzz_oauth_tokens`.
