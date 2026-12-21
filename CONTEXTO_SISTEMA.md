# Contexto Vivo do Sistema — GIANTS Flow (`sistema-eventos`)

**Última atualização:** 2026-12-21
**Ambiente Frontend (Produção):** `https://giants-flow.acelerador.workers.dev` (Cloudflare Workers Static Assets)
**Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`)

## 1. Arquitetura e Fonte Única de Verdade
- **Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`), plano Free (500 MB disco / 5 GB egress mensal).
- **Frontend React (`frontend-react`):** Hospedado no Cloudflare Workers Static Assets (`wrangler.jsonc`), conectando diretamente ao Supabase via chave pública `anon` (`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` configuradas em *Build variables*). Deploy automático via Workers Builds conectado à branch `main` de `rodrigomoreira-cmd/Giants-Flow` (`npm run build` -> `npx wrangler deploy`).
- **Cliente Supabase (`frontend-react/src/lib/supabase.js`):** Instância única com `persistSession: true`, `autoRefreshToken: true` e `detectSessionInUrl: true`. `src/services/supabaseClient.js` apenas reexporta `../lib/supabase`.
- **Conexão Backend (`src/infrastructure/database/connection.js`):** Lê `process.env.DATABASE_URL` como fonte única com SSL automático e contexto RLS via `AsyncLocalStorage`.
- **Escopo Ativo:** Operação central de turmas, fichas, entrevistas, mesas, propostas, aprovações e financeiro/cashback. Integração Eduzz/Blinket removida do repositório (commit `7678273`).
- **Design System (`VÉRTICE.`):** Tokens oficiais consolidados em `index.css` (`#E9E6DD` / `#2C2C29`), wrapper `.vertice-shell` em `App.jsx` e normalização global em `polish.css`. `Home.jsx` migrado para Split Workspace (Papel / Obsidiana) em CSS Grid (`.v-split` com `align-items: stretch` e `overflow-x: clip`, `.v-quick-grid` 1/2/3/4 colunas). `NotificationBell.jsx` migrado para o padrão **VÉRTICE.** (`e1170d5` / `5220f55`).

## 2. Segurança, Sessão, Autenticação OAuth e RLS
- **Expiração de Sessão em Cache (`frontend-react/src/lib/session.js`):** Controle central de TTL (padrão `480` minutos via `VITE_SESSION_TTL_MINUTES`), integrado ao `Login.jsx` e `App.jsx` com `supabase.auth.signOut()` automático ao expirar.
- **Autenticação Google Corporativa (`@grupoacelerador.com.br`):**
  - Redirect URLs registradas no projeto para `https://giants-flow.acelerador.workers.dev` e `https://giants-flow.acelerador.workers.dev/**` (pendente apenas confirmar/marcar no checklist pós-deploy).
  - Rota `/auth/callback` + detector `isJanelaOAuthPopup()` via `localStorage` (`giants_oauth_popup_ts`) no `App.jsx` e `Login.jsx` para contornar a limpeza de `window.name` pelo Chrome após redirect cross-origin.
- **Incidente Diagnosticado — "Estado Fantasma `anon`" (2026-12-18):**
  - Causa confirmada para indicadores zerados e telas vazias (`Início`, `Empresas`, `Salão & Mesas`, `Entrevistas`, `Cashback`, `Usuários & Acessos`, `Cadastro Geral`): `sessao_operador` permaneceu em cache (login em `18/12/2026, 14:30:35`, JWT interno expirado às `15:30:35`, `cacheExpiresAt` até `22:30:35`) sem existir `sb-*-auth-token` no `localStorage` nem no `sessionStorage`.
  - Como `session.js` validava apenas `cacheExpiresAt || expiresAt` (sem chamar `supabase.auth.getSession()` nem escutar `onAuthStateChange`), o app continuava exibindo o usuário como logado (`ADMIN`) e enviava consultas como `anon`. O PostgREST devolvia `HTTP 200` com `[]` silenciosamente nas tabelas com RLS, enquanto `auditoria_eventos` e `turmas` (`rls=false`) continuavam carregando.
  - **Correção pendente de aplicação/push:** atualizar `session.js` (`validarSessaoSupabase`, `limparSessaoLocal`, listener `onAuthStateChange`), `App.jsx` (`RotaAutorizada` aguardando validação da sessão Supabase) e `Login.jsx` (`limparSessaoLocal` em recusa + deduplicação de `setSession()` entre `BroadcastChannel` e `storage`).
- **RLS no Supabase (`public`):**
  - Funções auxiliares **`SECURITY DEFINER`** `public.fn_app_user_role()` e `public.fn_app_user_id()` (`STABLE`, `SET search_path = public, pg_temp`): priorizam `current_setting('app.user_role'/'app.current_user_id', true)` (backend Node / n8n / scripts SQL) e fazem fallback para `public.usuarios` (`ativo IS TRUE`, `UPPER(TRIM(papel))`) via `auth.jwt() ->> 'email'`. A normalização de caixa é necessária porque `public.usuarios.papel` mistura `'admin'`, `'ADMIN'`, `'aprovador'`, `'entrevistador'` e `'FINANCEIRO'`.
  - **22 policies atualizadas** nas 8 tabelas protegidas (`analises_financeiras`, `aplicacoes`, `fichas`, `log_auditoria`, `produtos`, `propostas`, `regras_comerciais`, `usuarios`), preservando `usuarios_select_authenticated` (`SELECT` para `authenticated`). Verificado: zero policies antigas restando com `current_setting`.
  - `public.vw_fichas_operacao` usa `security_invoker=true` (herda as policies de `public.fichas`).
  - `public.sync_health_status` possui `rls=true` com `sync_health_read_auth` (`SELECT | true`) e `sync_health_write_auth` (`ALL | true`) — `roles` ainda pendentes de conferência.
  - **Tabelas sem RLS (`rls=false`):** `public.auditoria_eventos`, `public.turmas` e `public.mesas` (avaliar ativação de RLS restrito a `authenticated` após blindar o fluxo de login/JWT).

## 3. Otimização de Consumo e Realtime (Supabase Free)
- **Auditoria Essencial (`public.fn_registrar_auditoria`):** Registra em `log_auditoria` somente o diff JSONB dos campos alterados (`OLD` vs `NEW`), reduzindo o banco de **338 MB** para **~21 MB** (< 4,5% da cota gratuita). *Atenção:* ainda lê somente `current_setting('app.*')` — pendente atualizar para `fn_app_user_id()` / `fn_app_user_role()`.
- **Publicação Supabase (`supabase_realtime`):** Habilitada com `REPLICA IDENTITY FULL` em `fichas`, `propostas`, `mesas`, `turmas`.
- **Frontend React:** `<SincronizadorRealtime />` global no `App.jsx` + `useRealtimeListener` em modo silencioso nas 9 telas operacionais (`WarRoom`, `Home`, `Companies`, `CompanyDetail`, `Approvals`, `Interviews`, `InterviewDetail`, `Lunch`, `CashbackCompanies`). `NotificationBell.jsx` consome via evento global `giants:realtime-sync` (com fallback de polling em 30s).

## 4. Schema Relevante & Débitos Técnicos Abertos
- **Volume de dados confirmado (2026-12-18):**
  - Turma **`1491`** (`AE #86`): **`653` fichas** e **`35` propostas**.
  - Turma **`3715973`** (`T-TESTE`): **`22` fichas** e **`10` propostas**.
  - `public.mesas`: **`20` mesas globais (`numero < 1000`)** — nenhuma nas faixas `1491xxx` ou `3715973xxx` (por isso ocupação aparece `0 / 0` nessas turmas até criação de mesas).
- **Mesas por turma:** `public.mesas` não possui coluna `turma_id`; o frontend usa `baseTurma = turmaId * 1000` em `api.js`. A coluna `public.mesas.numero` foi alterada de `integer` (`int4`) para **`bigint` (`int8`)** para suportar turmas com `id > 2.147.483` (ex.: `3715973` `T-TESTE`, `3705045`, `3716754`, `3716785`). `fichas.mesa_alocada` permanece `integer` (`int4`) e deve receber apenas o número visual (`1..999`).
- **Pendências imediatas (Prioridade):**
  1. **Patch de autenticação (`session.js`, `App.jsx`, `Login.jsx`):** aplicar, buildar e subir para `origin/main`; em seguida testar **Sair → Entrar com Google Corporativo**, confirmar criação de `sb-*-auth-token` e carregamento dos dados nas telas.
  2. **Funções PostgreSQL no Supabase (confirmar execução):**
     - `public.fn_registrar_auditoria`: migrar de `current_setting('app.*')` para `fn_app_user_id()` / `fn_app_user_role()`.
     - `public.fn_bloquear_mutacao_turma_encerrada`: trocar `current_user` por `session_user` (em `SECURITY DEFINER`, `current_user` assume o owner e pode liberar bypass), substituir `public.meu_papel()` por `public.fn_app_user_role()` e corrigir encoding (`Opera??o` / `est?`).
  3. **Segurança RLS complementar:** conferir `roles` de `sync_health_status` (`SELECT/ALL | true`) e planejar RLS (`authenticated`) em `auditoria_eventos`, `turmas` e `mesas`.
  4. **Confirmar status no Git/Cloudflare:** verificar commit da compactação de `Alertas & Feed Ao Vivo` (`Home.jsx` / `.v-obsidian-scroll` em `index.css`) e status de `AdminCohorts.jsx` (`totaisAbas` + sobras Eduzz).
- **Outras pendências de infra/UI:**
  - Confirmar no Supabase Dashboard: execução do Bloco B (`fn_sync_evento_externo_para_ficha()` e `public.eventos_externos_participantes`), exclusão de `public.eduzz_oauth_tokens`, remoção das 3 Edge Functions deployadas da Eduzz e da secret `EDUZZ_API_TOKEN`.
  - Checklist de deploy (9/11 marcados): confirmar/marcar **Redirect URLs `*.workers.dev`** no Supabase Auth e atualizar **`CORS_ORIGIN`** no Render (se o backend Node ainda estiver ativo).
  - Validar criação/exclusão de mesa na turma `3715973` (`fn_mesas_after_delete`).
  - Próximas migrações visuais **VÉRTICE.** e polimento: `Companies.jsx`, `Approvals.jsx`, `WarRoom.jsx`, `Lunch.jsx`, limpeza das abas legadas `EVENTOS` / `ENTRADA` em `AdminCohorts.jsx` e correção do typo `"Níveis de Açõesso"` em `AdminUsers.jsx`.
  - Débito estrutural futuro: adicionar `turma_id` em `public.mesas` para aposentar `turmaId * 1000` e revisar `mesaNumero` em `/entrevistas/auto-distribuir`.

## 5. Histórico de Evolução
- **[2026-12-10] Migração Supabase:** Schema recriado do zero no projeto `zipqekimxdgxxmccewlg` via Session Pooler IPv4; serviços Docker `app_sistema` e `frontend` unificados na fonte única.
- **[2026-12-10 17:43] Supabase Ativo e Containers Validados:** Dump importado via Session Pooler (`aws-0-sa-east-1.pooler.supabase.com`), Realtime habilitado e reload silencioso nas 9 telas operacionais.
- **[2026-12-10 17:43] Limpeza de Eventos Externos no Supabase:** Tabela `public.eventos_externos_participantes` truncada (~36 MB liberados), mantendo a estrutura naquele momento.
- **[2026-12-10 17:46] Workflow n8n Operacional (05h):** Sincronização incremental (janela de 30 dias) de `turmas` e `fichas` para o Supabase via lote JSONB com deduplicação intra-lote e filtro `IS DISTINCT FROM`.
- **[2026-12-10 17:50] GitHub Sincronizado:** Arquivos `.bak` removidos e branch `main` sincronizada com `rodrigomoreira-cmd/Giants-Flow.git`.
- **[2026-12-15] Expiração de Sessão em Cache:** Implementado controle central em `frontend-react/src/lib/session.js` (padrão 480 min via `VITE_SESSION_TTL_MINUTES`) integrado ao `Login.jsx` e `App.jsx` com `signOut` automático no Supabase.
- **[2026-12-15] Deploy Cloudflare Workers & Ajustes Supabase:** Frontend publicado em `https://giants-flow.acelerador.workers.dev` via Workers Builds; adicionadas colunas `tipo_evento` (`DEFAULT 'INTERNO'`) e `origem_externa` em `public.turmas` (destravando `get_turmas_resumo`); habilitada policy `usuarios_select_authenticated` e perfil `ADMIN` em `public.usuarios`.
- **[2026-12-15] Correção do Callback OAuth no Modal:** Adicionada rota `/auth/callback` e detecção cross-origin via `giants_oauth_popup_ts` em `App.jsx` e `Login.jsx` para fechar o popup após o login sem duplicar a aplicação (`f957ae1`).
- **[2026-12-18] Base VÉRTICE. e Cockpit Home:** Shell e base visual (`1bffbc5`), tokens `#E9E6DD` / `#2C2C29` e normalização em `polish.css` (`8add0c2`), `Home.jsx` em Split Workspace com correção de `useRealtimeListener` fora de `.map()` (`834587a`) e migração de `NotificationBell.jsx` (`5220f55`, `e1170d5`).
- **[2026-12-18] Remoção definitiva Eduzz:** Removidas Edge Functions `eduzz-blinket-webhook`, `listar-eventos-eduzz` e `sync-eduzz-evento`, rotas `/eduzz/*` e `/sincronizar-eduzz`, modal/CSV em `AdminCohorts.jsx` e `EDUZZ_EXTERNO` em `importador-base.js` (`7678273`).
- **[2026-12-18] Mesas bigint (`int8`) e Split Workspace:** `public.mesas.numero` ampliada para `bigint`; commit `3cc091a` removeu `delete().lt('numero', 1000)` em `POST /mesas/zerar` e blindou `PATCH` de mesas contra overflow; commit `f7d8258` corrigiu `GET /clientes` (`params.get('turmaId') || params.get('turma_id')`), migrou `.v-split` para CSS Grid, criou `.v-quick-grid` (1/2/3/4 colunas) em `index.css`/`Home.jsx` e trocou `100vw` por `100%` em `App.jsx`. Ajuste de `flex: '1 0 auto'` / `overflow-x: clip` corrigiu o corte do fundo `#141413` na rolagem. Commit `77234c5` atualizou a versão anterior deste contexto.
- **[2026-12-18] RLS via JWT + Diagnóstico de Sessão Fantasma:** Criadas `public.fn_app_user_role()` e `public.fn_app_user_id()` (`SECURITY DEFINER`) e atualizadas as 22 policies nas 8 tabelas protegidas para aceitar JWT do Supabase Auth (com fallback para `app.*`). Confirmado em DevTools que as telas vazias vinham da ausência de `sb-*-auth-token` com `sessao_operador` expirado (requisições saindo como `anon`). Patch de `session.js`/`App.jsx`/`Login.jsx` pronto para aplicação.
