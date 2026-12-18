# Contexto Vivo do Sistema — GIANTS Flow (`sistema-eventos`)

**Última atualização:** 2026-12-18
**Ambiente Frontend (Produção):** `https://giants-flow.acelerador.workers.dev` (Cloudflare Workers Static Assets)
**Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`)

## 1. Arquitetura e Fonte Única de Verdade
- **Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`), plano Free (500 MB disco / 5 GB egress mensal).
- **Frontend React (`frontend-react`):** Hospedado no Cloudflare Workers Static Assets (`wrangler.jsonc`), conectando diretamente ao Supabase via chave pública `anon` (`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` configuradas em *Build variables*). Deploy automático via Workers Builds conectado à branch `main` de `rodrigomoreira-cmd/Giants-Flow` (`npm run build` -> `npx wrangler deploy`).
- **Conexão Backend (`src/infrastructure/database/connection.js`):** Lê `process.env.DATABASE_URL` como fonte única com SSL automático e contexto RLS via `AsyncLocalStorage`.
- **Escopo Ativo:** Operação central de turmas, fichas, entrevistas, mesas, propostas, aprovações e financeiro/cashback. Integração Eduzz/Blinket removida do repositório (commit `7678273`).
- **Design System (`VÉRTICE.`):** Tokens oficiais consolidados em `index.css` (`#E9E6DD` / `#2C2C29`), wrapper `.vertice-shell` em `App.jsx` e normalização global em `polish.css`. `Home.jsx` migrado para Split Workspace 68% Papel / 32% Obsidiana.

## 2. Segurança, Sessão e Autenticação OAuth
- **Expiração de Sessão em Cache (`frontend-react/src/lib/session.js`):** Controle central de TTL (padrão `480` minutos, configurável via `VITE_SESSION_TTL_MINUTES`), integrado ao `Login.jsx` e `App.jsx` com `supabase.auth.signOut()` automático ao expirar.
- **Autenticação Google Corporativa (`@grupoacelerador.com.br`):**
  - Redirect URLs configuradas no Supabase Auth para `https://giants-flow.acelerador.workers.dev` e `https://giants-flow.acelerador.workers.dev/**`.
  - Rota `/auth/callback` + detector `isJanelaOAuthPopup()` via `localStorage` (`giants_oauth_popup_ts`) no `App.jsx` e `Login.jsx` para contornar a limpeza de `window.name` pelo Chrome após redirect cross-origin, garantindo fechamento do modal e sincronização imediata da janela principal.
  - Tabela `public.usuarios` com RLS habilitado (`usuarios_select_authenticated` para `SELECT` de usuários autenticados).

## 3. Otimização de Consumo e Realtime (Supabase Free)
- **Auditoria Essencial (`public.fn_registrar_auditoria`):** Registra em `log_auditoria` somente o diff JSONB dos campos alterados (`OLD` vs `NEW`), reduzindo o banco de **338 MB** para **~21 MB** (< 4,5% da cota gratuita).
- **Publicação Supabase (`supabase_realtime`):** Habilitada com `REPLICA IDENTITY FULL` em `fichas`, `propostas`, `mesas`, `turmas`.
- **Frontend React:** `<SincronizadorRealtime />` global no `App.jsx` + `useRealtimeListener` em modo silencioso nas 9 telas operacionais (`WarRoom`, `Home`, `Companies`, `CompanyDetail`, `Approvals`, `Interviews`, `InterviewDetail`, `Lunch`, `CashbackCompanies`). `NotificationBell.jsx` consome via evento global `giants:realtime-sync` (com fallback de polling em 30s).

## 4. Schema Relevante & Débitos Técnicos Abertos
- **Mesas por turma:** `public.mesas` não possui coluna `turma_id`; o frontend usa `baseTurma = turmaId * 1000` em `api.js`. A coluna `public.mesas.numero` foi alterada de `integer` (`int4`) para **`bigint` (`int8`)** para suportar turmas com `id > 2.147.483` (ex.: `3715973` `T-TESTE`, `3705045`, `3716754`, `3716785`). `fichas.mesa_alocada` permanece `integer` (`int4`) e deve receber apenas o número visual (`1..999`).
- **Pendências de verificação/infra:**
  - Confirmar envio para `main` de `api.js` (remoção de `delete().lt('numero', 1000)` + guarda `.or()` para `int4`), `AdminCohorts.jsx` (`totaisAbas` + sobras Eduzz) e `NotificationBell.jsx` (VÉRTICE.).
  - Confirmar no Supabase Dashboard: execução do Bloco B (`fn_sync_evento_externo_para_ficha()` e `public.eventos_externos_participantes`), exclusão de `public.eduzz_oauth_tokens`, remoção das 3 Edge Functions deployadas da Eduzz e da secret `EDUZZ_API_TOKEN`.
  - Confirmar `CORS_ORIGIN` no Render (se o backend Node estiver ativo) e validar criação/exclusão de mesa na turma `3715973` (`fn_mesas_after_delete`).
  - Próximas migrações visuais VÉRTICE.: `Companies.jsx`, `Approvals.jsx`, `WarRoom.jsx`, `Lunch.jsx` e limpeza das abas legadas `EVENTOS` / `ENTRADA` em `AdminCohorts.jsx`.
  - Débito estrutural futuro: adicionar `turma_id` em `public.mesas` para aposentar o cálculo `turmaId * 1000` e revisar `mesaNumero` em `/entrevistas/auto-distribuir`.

## 5. Histórico de Evolução
- **[2026-12-10] Migração Supabase:** Schema recriado do zero no projeto `zipqekimxdgxxmccewlg` via Session Pooler IPv4; serviços Docker `app_sistema` e `frontend` unificados na fonte única.
- **[2026-12-10 17:43] Supabase Ativo e Containers Validados:** Dump importado via Session Pooler (`aws-0-sa-east-1.pooler.supabase.com`), Realtime habilitado e reload silencioso nas 9 telas operacionais.
- **[2026-12-10 17:43] Limpeza de Eventos Externos no Supabase:** Tabela `public.eventos_externos_participantes` truncada (~36 MB liberados), mantendo a estrutura naquele momento.
- **[2026-12-10 17:46] Workflow n8n Operacional (05h):** Sincronização incremental (janela de 30 dias) de `turmas` e `fichas` para o Supabase via lote JSONB com deduplicação intra-lote e filtro `IS DISTINCT FROM`.
- **[2026-12-10 17:50] GitHub Sincronizado:** Arquivos `.bak` removidos e branch `main` sincronizada com `rodrigomoreira-cmd/Giants-Flow.git`.
- **[2026-12-15] Expiração de Sessão em Cache:** Implementado controle central em `frontend-react/src/lib/session.js` (padrão 480 min via `VITE_SESSION_TTL_MINUTES`) integrado ao `Login.jsx` e `App.jsx` com `signOut` automático no Supabase.
- **[2026-12-15] Deploy Cloudflare Workers & Ajustes Supabase:** Frontend publicado em `https://giants-flow.acelerador.workers.dev` via Workers Builds; adicionadas colunas `tipo_evento` (`DEFAULT 'INTERNO'`) e `origem_externa` em `public.turmas` (destravando `get_turmas_resumo`); habilitada policy `usuarios_select_authenticated` e perfil `ADMIN` em `public.usuarios`.
- **[2026-12-15] Correção do Callback OAuth no Modal:** Adicionada rota `/auth/callback` e detecção cross-origin via `giants_oauth_popup_ts` em `App.jsx` e `Login.jsx` para fechar o popup após o login sem duplicar a aplicação (`f957ae1`).
- **[2026-12-18] Base VÉRTICE. e Cockpit Home:** Shell e base visual (`1bffbc5`), tokens `#E9E6DD` / `#2C2C29` e normalização em `polish.css` (`8add0c2`), e `Home.jsx` em Split Workspace 68/32 com correção do hook `useRealtimeListener` movido para fora de `.map()` (`834587a`).
- **[2026-12-18] Remoção definitiva Eduzz:** Removidas Edge Functions `eduzz-blinket-webhook`, `listar-eventos-eduzz` e `sync-eduzz-evento`, rotas `/eduzz/*` e `/sincronizar-eduzz`, modal/CSV em `AdminCohorts.jsx` e `EDUZZ_EXTERNO` em `importador-base.js` (`7678273`), além da remoção planejada de `eduzz_evento_id` em `get_turmas_resumo()` e `public.eduzz_oauth_tokens` no banco.
- **[2026-12-18] Mesas bigint (`int8`):** `public.mesas.numero` ampliada para `bigint` no Supabase para suportar `turmaId * 1000` em turmas com ID > `2.147.483` (ex.: `3715973`). Patch local em `api.js` removeu `delete().lt('numero', 1000)` em `POST /mesas/zerar` e blindou `.or()` contra overflow `int4` (build aprovado; confirmar push).
