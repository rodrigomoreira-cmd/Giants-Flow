# Contexto Vivo do Sistema — GIANTS Flow (`sistema-eventos`)

**Última atualização:** 2026-12-23
**Ambiente Frontend (Produção):** `https://giants-flow.acelerador.workers.dev` (Cloudflare Workers Static Assets)
**Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`)
**Caminho local atual:** `C:\Projetos\sistema-eventos\codigo` (frontend em `frontend-react`)

## Acordo de Trabalho
- Sempre validar em etapas (queries somente leitura ou inspeção de arquivos) e aguardar retorno do usuário antes de gerar migrations, queries finais ou patches de código.

## 1. Arquitetura e Fonte Única de Verdade
- **Frontend React (`frontend-react`):** Hospedado no Cloudflare Workers Static Assets (`wrangler.jsonc`), conectando diretamente ao Supabase via chave pública `anon` (`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` configuradas em *Build variables*). Deploy automático via Workers Builds conectado à branch `main` de `rodrigomoreira-cmd/Giants-Flow` (`npm run build` -> `npx wrangler deploy`). Dependências atuais incluem `xlsx` (`^0.18.5`) e `wrangler` (`^4.173.1`) no `package-lock.json` oficial.
- **Cliente Supabase (`frontend-react/src/lib/supabase.js`):** Instância única com `persistSession: true`, `autoRefreshToken: true` e `detectSessionInUrl: true`. `src/services/supabaseClient.js` apenas reexporta `../lib/supabase`.
- **Conexão Backend (`src/infrastructure/database/connection.js`):** Lê `process.env.DATABASE_URL` como fonte única com SSL automático e contexto RLS via `AsyncLocalStorage`.
- **Escopo Ativo:** Operação central de turmas, fichas, entrevistas, mesas, propostas, aprovações e financeiro/cashback. Integração Eduzz/Blinket removida do repositório (commit `7678273`).
- **Design System (`VÉRTICE.`):** Tokens oficiais consolidados em `index.css` (`#E9E6DD` / `#2C2C29`), wrapper `.vertice-shell` em `App.jsx` e normalização global em `polish.css`. `Home.jsx` migrado para Split Workspace (Papel / Obsidiana) em CSS Grid (`.v-split` com `align-items: stretch` e `overflow-x: clip`, `.v-quick-grid` 1/2/3/4 colunas). `NotificationBell.jsx` migrado para o padrão **VÉRTICE.** (`e1170d5` / `5220f55`).
- **Script de deploy (`scripts/push-deploy.ps1`):** Ainda referencia o caminho antigo `C:\Users\rodrigo.moreira_grup\Desktop\sistema-eventos` — atualizar se voltar a usá-lo neste ambiente.

## 2. Segurança, Sessão, Autenticação OAuth e RLS
- **Expiração de Sessão em Cache (`frontend-react/src/lib/session.js`):** Controle central de TTL (padrão `480` minutos via `VITE_SESSION_TTL_MINUTES`), integrado ao `Login.jsx` e `App.jsx` com `supabase.auth.signOut()` automático ao expirar.
- **Autenticação Google Corporativa (`@grupoacelerador.com.br`):**
  - Redirect URLs registradas no projeto para `https://giants-flow.acelerador.workers.dev` e `https://giants-flow.acelerador.workers.dev/**` (pendente apenas confirmar/marcar no checklist pós-deploy).
  - Rota `/auth/callback` + detector `isJanelaOAuthPopup()` via `localStorage` (`giants_oauth_popup_ts`) no `App.jsx` e `Login.jsx` para contornar a limpeza de `window.name` pelo Chrome após redirect cross-origin.
- **Incidente — "Estado Fantasma `anon`" (2026-12-18):**
  - Causa confirmada para indicadores zerados e telas vazias (`Início`, `Empresas`, `Salão & Mesas`, `Entrevistas`, `Cashback`, `Usuários & Acessos`, `Cadastro Geral`): `sessao_operador` permaneceu em cache (login em `18/12/2026, 14:30:35`, JWT interno expirado às `15:30:35`, `cacheExpiresAt` até `22:30:35`) sem existir `sb-*-auth-token` no `localStorage` nem no `sessionStorage`.
  - Como `session.js` validava apenas `cacheExpiresAt || expiresAt`, o app seguia exibindo o usuário como logado (`ADMIN`) e enviava consultas como `anon` (PostgREST retornando `HTTP 200` com `[]` nas tabelas com RLS).
  - **Status:** Correção já presente no `origin/main` no commit `4a151f8` (`fix(auth): validar sessao Supabase Auth e evitar estado fantasma anon`); validar em produção o fluxo **Sair → Entrar com Google Corporativo**.
- **RLS no Supabase (`public`):**
  - Funções auxiliares **`SECURITY DEFINER`** `public.fn_app_user_role()` e `public.fn_app_user_id()` (`STABLE`, `SET search_path = public, pg_temp`): priorizam `current_setting('app.user_role'/'app.current_user_id', true)` (backend Node / n8n / scripts SQL) e fazem fallback para `public.usuarios` (`ativo IS TRUE`, `UPPER(TRIM(papel))`) via `auth.jwt() ->> 'email'`. A normalização de caixa é necessária porque `public.usuarios.papel` mistura `'admin'`, `'ADMIN'`, `'aprovador'`, `'entrevistador'` e `'FINANCEIRO'`.
  - **22 policies atualizadas** nas 8 tabelas protegidas (`analises_financeiras`, `aplicacoes`, `fichas`, `log_auditoria`, `produtos`, `propostas`, `regras_comerciais`, `usuarios`), preservando `usuarios_select_authenticated` (`SELECT` para `authenticated`). Verificado: zero policies antigas restando com `current_setting`.
  - `public.vw_fichas_operacao` usa `security_invoker=true` (herda as policies de `public.fichas`).
  - `public.sync_health_status` possui `rls=true` com `sync_health_read_auth` (`SELECT | true`) e `sync_health_write_auth` (`ALL | true`) — `roles` ainda pendentes de conferência.
  - **Tabelas sem RLS (`rls=false`):** `public.auditoria_eventos`, `public.turmas` e `public.mesas` (avaliar ativação de RLS restrito a `authenticated` após validar o fluxo de login/JWT).

## 3. Otimização de Consumo e Realtime (Supabase Free)
- **Auditoria Essencial (`public.fn_registrar_auditoria`):** Registra em `log_auditoria` somente o diff JSONB dos campos alterados (`OLD` vs `NEW`), reduzindo o banco de **338 MB** para **~21 MB** (< 4,5% da cota gratuita). *Atenção:* ainda lê somente `current_setting('app.*')` — pendente atualizar para `fn_app_user_id()` / `fn_app_user_role()`.
- **Publicação Supabase (`supabase_realtime`):** Habilitada com `REPLICA IDENTITY FULL` em `fichas`, `propostas`, `mesas`, `turmas`.
- **Frontend React:** `<SincronizadorRealtime />` global no `App.jsx` + `useRealtimeListener` em modo silencioso nas 9 telas operacionais (`WarRoom`, `Home`, `Companies`, `CompanyDetail`, `Approvals`, `Interviews`, `InterviewDetail`, `Lunch`, `CashbackCompanies`). `NotificationBell.jsx` consome via evento global `giants:realtime-sync` (com fallback de polling em 30s).

## 4. Integração ERP / SGA e Rastreamento de Vendedor & SDR (2026-12-23)
- **Origem `gold."Gold_ERP_Vendas"`:**
  - `"vendendor"` (Closer / Especialista) -> gravado como `vendedor_nome`.
  - `"vendendorSDR"` (SDR) -> gravado como `sdr_nome`.
  - `"departamento"` -> gravado como `vendedor_departamento` (vinculado à mesma venda selecionada para `vendedor_nome`; `'-'` e `'Não Informado'` viram `NULL`).
  - Sem filtro de departamento na carga (todas as vendas válidas com `COALESCE("devolucao", 0) = 0` e sem `%cancelad%` em `statusDescricao`/`statusContrato` entram no cashback e na busca de pessoas; `vendedor_departamento` fica armazenado para futura distribuição de `Lead Novo` para o time `Comercial`).
  - Higienização: substitui `CHR(160)` por espaço e colapsa `\s+`; transforma em `NULL` os placeholders `'VENDA ONLINE'`, `'Sem Operação SDR'` e `'SDR Desativado'`.
  - Prioridade independente por papel (`vendedor_nome` e `sdr_nome`), com match por CNPJ de 14 dígitos e fallback por razão social (`dataAtualizacao DESC NULLS LAST, ordem_venda DESC`).
  - Regra de classificação: `vendedor_nome` preenchido (qualquer departamento) = **Lead Base**; vazio = **Lead Novo**.
- **Origem `silver."Silver_SGA_Pessoas"`:**
  - `LEFT JOIN` via `ssp."pesId"::text = gsi."pesId"::text` (unicidade validada: `40.062` linhas / `40.062` IDs distintos; `38.945` telefones e `40.031` e-mails preenchidos; `0` casos preenchidos só no Gold entre os IDs presentes na Silver).
  - `telefone` e `email` passaram a vir de `ssp."pesTelefone"` e `ssp."pesEmail"`; `cpf` foi removido da query de origem e do upsert (valores já gravados em `public.fichas` permanecem intactos).
- **Schema Supabase & Snapshot Validado (2026-12-23):**
  - Adicionadas `vendedor_nome`, `vendedor_departamento` e `sdr_nome` em `public.fichas` e no final de `public.vw_fichas_operacao` (preservando a ordem das 54 colunas existentes e mantendo `security_invoker = true`).
  - Snapshot após carga: **`12.530` fichas** (`2.418` com `vendedor_nome` = `Lead Base`, `10.112` sem `vendedor_nome` = `Lead Novo`, `2.048` com `sdr_nome`, `2.391` com `vendedor_departamento`: `Sucesso do Cliente: 2.159`, `Comercial: 152`, `Merchandinsing: 62`, `Marketing: 18`, `(vazio): 10.139`).
- **n8n (1º e 2º nós atualizados e executados):**
  - `updated_at_origem` considera SGA, cashback ERP, vendedor e SDR.
  - No upsert, `vendedor_departamento` só é sobrescrito quando `dp.vendedor_nome IS NOT NULL`, evitando misturar departamento antigo com vendedor novo.
- **Frontend (`frontend-react`):**
  - `src/services/api.js`: `COLS_VW_FICHAS_OPERACAO` inclui `'vendedor_nome'`, `'vendedor_departamento'` e `'sdr_nome'`.
  - `src/pages/Companies.jsx`: calcula `isLeadBase`, `vendedorNome`, `sdrNome` e `vendedorDepartamento` no agrupamento por empresa; busca inclui vendedor, SDR, `"lead base"` e `"lead novo"`; chips `Lead Base` e `Lead Novo`; badge na empresa e linha exibindo Vendedor (Departamento) e SDR quando preenchidos.
  - `src/pages/CompanyDetail.jsx`: consome `/clientes?turmaId=...`; card **Responsáveis Atribuídos** exibe classificação (`Lead Base` / `Lead Novo`), `Vendedor (Closer)` com departamento e `SDR` com dados reais.

## 5. Schema Relevante & Débitos Técnicos Abertos
- **Volume de dados de referência (2026-12-18):**
  - Turma **`1491`** (`AE #86`): **`653` fichas** e **`35` propostas**.
  - Turma **`3715973`** (`T-TESTE`): **`22` fichas** e **`10` propostas**.
  - `public.mesas`: **`20` mesas globais (`numero < 1000`)** — nenhuma nas faixas `1491xxx` ou `3715973xxx` (por isso ocupação aparece `0 / 0` nessas turmas até criação de mesas).
- **Mesas por turma:** `public.mesas` não possui coluna `turma_id`; o frontend usa `baseTurma = turmaId * 1000` em `api.js`. A coluna `public.mesas.numero` foi alterada de `integer` (`int4`) para **`bigint` (`int8`)** para suportar turmas com `id > 2.147.483` (ex.: `3715973` `T-TESTE`, `3705045`, `3716754`, `3716785`). `fichas.mesa_alocada` permanece `integer` (`int4`) e deve receber apenas o número visual (`1..999`).
- **Pendências prioritárias:**
  1. **Deploy e validação pós-push (2026-12-23):** confirmar build verde no Cloudflare Workers Builds após o push de Vendedor/SDR + `Lead Base`/`Lead Novo`, validar a tela de **Empresas** / **Detalhes da Empresa** e testar **Sair → Entrar com Google Corporativo** (criação de `sb-*-auth-token` com o fix `4a151f8`).
  2. **Checklist de deploy (9/11 marcados):** confirmar/marcar **Redirect URLs `*.workers.dev`** no Supabase Auth (`https://giants-flow.acelerador.workers.dev/**`) e atualizar **`CORS_ORIGIN`** no Render (`giants-flow-api`, sem barra final, se o backend Node ainda estiver ativo).
  3. **n8n:** se o backfill usou `DATE '2000-01-01'`, confirmar que `corte_incremental` voltou para `NOW() - INTERVAL '30 days'`.
  4. **Funções PostgreSQL no Supabase (confirmar execução):**
     - `public.fn_registrar_auditoria`: migrar de `current_setting('app.*')` para `fn_app_user_id()` / `fn_app_user_role()`.
     - `public.fn_bloquear_mutacao_turma_encerrada`: trocar `current_user` por `session_user` (em `SECURITY DEFINER`, `current_user` assume o owner e pode liberar bypass), substituir `public.meu_papel()` por `public.fn_app_user_role()` e corrigir encoding (`Opera??o` / `est?`).
  5. **Segurança RLS complementar:** conferir `roles` de `sync_health_status` (`SELECT/ALL | true`) e planejar RLS (`authenticated`) em `auditoria_eventos`, `turmas` e `mesas`.
- **Outras pendências de infra/UI:**
  - Confirmar no Supabase Dashboard: execução do Bloco B (`fn_sync_evento_externo_para_ficha()` e `public.eventos_externos_participantes`), exclusão de `public.eduzz_oauth_tokens`, remoção das 3 Edge Functions deployadas da Eduzz e da secret `EDUZZ_API_TOKEN`.
  - Atualizar caminho local em `scripts/push-deploy.ps1` (atualmente `Desktop\sistema-eventos`).
  - Revisar `npm audit` futuramente (sem `--force` às cegas) e avaliar code-splitting do pacote `xlsx`.
  - Validar criação/exclusão de mesa na turma `3715973` (`fn_mesas_after_delete`).
  - Próximas migrações visuais **VÉRTICE.** e polimento: `Companies.jsx`, `Approvals.jsx`, `WarRoom.jsx`, `Lunch.jsx`, limpeza das abas legadas `EVENTOS` / `ENTRADA` em `AdminCohorts.jsx` e correção do typo `"Níveis de Açõesso"` em `AdminUsers.jsx`.
  - Evolução futura: usar `vendedor_departamento` para distribuição automática de `Lead Novo` entre vendedores do `Comercial`.
  - Débito estrutural futuro: adicionar `turma_id` em `public.mesas` para aposentar `turmaId * 1000` e revisar `mesaNumero` em `/entrevistas/auto-distribuir`.

## 6. Histórico de Evolução
- **[2026-12-10] Migração Supabase:** Schema recriado do zero no projeto `zipqekimxdgxxmccewlg` via Session Pooler IPv4; serviços Docker `app_sistema` e `frontend` unificados na fonte única.
- **[2026-12-10 17:43] Supabase Ativo e Containers Validados:** Dump importado via Session Pooler (`aws-0-sa-east-1.pooler.supabase.com`), Realtime habilitado e reload silencioso nas 9 telas operacionais.
- **[2026-12-10 17:43] Limpeza de Eventos Externos no Supabase:** Tabela `public.eventos_externos_participantes` truncada (~36 MB liberados), mantendo a estrutura naquele momento.
- **[2026-12-10 17:46] Workflow n8n Operacional (05h):** Sincronização incremental (janela de 30 dias) de `turmas` e `fichas` para o Supabase via lote JSONB com deduplicação intra-lote e filtro `IS DISTINCT FROM`.
- **[2026-12-10 17:50] GitHub Sincronizado:** Arquivos `.bak` removidos e branch `main` sincronizada com `rodrigomoreira-cmd/Giants-Flow.git`.
- **[2026-12-15] Expiração de Sessão em Cache:** Implementado controle central em `frontend-react/src/lib/session.js` (padrão 480 min via `VITE_SESSION_TTL_MINUTES`) integrado ao `Login.jsx` e `App.jsx` com `signOut` automático no Supabase.
- **[2026-12-15] Deploy Cloudflare Workers & Ajustes Supabase:** Frontend publicado em `https://giants-flow.acelerador.workers.dev` via Workers Builds; adicionadas colunas `tipo_evento` (`DEFAULT 'INTERNO'`) e `origem_externa` em `public.turmas` (destravando `get_turmas_resumo`); habilitada policy `usuarios_select_authenticated` e perfil `ADMIN` em `public.usuarios`.
- **[2026-12-15] Correção do Callback OAuth no Modal:** Adicionada rota `/auth/callback` e detecção cross-origin via `giants_oauth_popup_ts` em `App.jsx` e `Login.jsx` para fechar o popup após o login sem duplicar a aplicação (`f957ae1`).
- **[2026-12-18] Base VÉRTICE. e Cockpit Home:** Shell e base visual (`1bffbc5`), tokens `#E9E6DD` / `#2C2C29` e normalização em `polish.css` (`8add0c2`), `Home.jsx` em Split Workspace com correção de `useRealtimeListener` fora de `.map()` (`834587a`) e migração de `NotificationBell.jsx` (`5220f55`, `e1170d5`).
- **[2026-12-18] Remoção definitiva Eduzz:** Removidas Edge Functions `eduzz-blinket-webhook`, `listar-eventos-eduzz` e `sync-eduzz-evento`, rotas `/eduzz/*` e `/sincronizar-eduzz`, modal/CSV em `AdminCohorts.jsx` e `EDUZZ_EXTERNO` em `importador-base.js` (`7678273`, `6009661`).
- **[2026-12-18] Mesas bigint (`int8`) e Split Workspace:** `public.mesas.numero` ampliada para `bigint`; commit `3cc091a` removeu `delete().lt('numero', 1000)` em `POST /mesas/zerar` e blindou `PATCH` de mesas contra overflow; commit `f7d8258` corrigiu `GET /clientes` (`params.get('turmaId') || params.get('turma_id')`), migrou `.v-split` para CSS Grid, criou `.v-quick-grid` (1/2/3/4 colunas) em `index.css`/`Home.jsx` e trocou `100vw` por `100%` em `App.jsx`. Ajustes de rolagem/altura do feed ao vivo (`3c712d3`, `994a978`). Commit `77234c5` atualizou a versão anterior deste contexto.
- **[2026-12-18 a 2026-12-21] RLS via JWT e Fix de Sessão Fantasma:** Criadas `public.fn_app_user_role()` e `public.fn_app_user_id()` (`SECURITY DEFINER`) e atualizadas as 22 policies nas 8 tabelas protegidas para aceitar JWT do Supabase Auth (com fallback para `app.*`). Fix de validação de sessão Supabase commitado no `origin/main` em `4a151f8`; contexto atualizado em `becab09`.
- **[2026-12-23] Vendedor, SDR e `Lead Base` / `Lead Novo`:** Adicionadas `vendedor_nome`, `vendedor_departamento` e `sdr_nome` em `public.fichas` e `public.vw_fichas_operacao`; `telefone`/`email` migrados para `silver."Silver_SGA_Pessoas"` e `cpf` removido da carga n8n; snapshot validado com `12.530` fichas (`2.418` `Lead Base` / `10.112` `Lead Novo`). Patches reaplicados sobre `origin/main` (`becab09`) em `api.js`, `Companies.jsx` e `CompanyDetail.jsx`, preservando o `package-lock.json` oficial (`xlsx` + `wrangler`) e consolidando este contexto.
- **[2026-12-23] Fix React error #310 (`useRealtimeListener`):** Movida a chamada de `useRealtimeListener` para o topo (logo após o `useEffect` principal) nas 8 telas onde estava fora das Rules of Hooks (`Approvals`, `CashbackCompanies`, `Companies`, `CompanyDetail`, `InterviewDetail`, `Interviews`, `Lunch` e `WarRoom`); `Home.jsx` já estava correta. Build validado (`681 ms`) e enviado para `origin/main`.

## Atualização 2026-12-23 — Exclusão de Turmas (ADMIN), Fix #310 e Deploy (registrado em 2026-12-28)

### Commits relevantes (`main`)
- `55a4ff4` — `feat(turmas): permitir exclusao completa por ADMIN via RPC com confirmacao` (`frontend-react/src/services/api.js`, `frontend-react/src/pages/AdminCohorts.jsx`; `59 insertions(+), 10 deletions(-)`).
- `af1b746` — `fix(realtime): mover useRealtimeListener para o topo nas 8 telas (React #310)`.

### Banco de Dados (Supabase `zipqekimxdgxxmccewlg.supabase.co`)
- Foreign keys mantidas como `ON DELETE NO ACTION` (`aplicacoes_turma_id_fkey`, `propostas_turma_id_fkey`, `propostas_aplicacao_id_fkey`).
- Criadas duas RPCs `SECURITY DEFINER`, com `REVOKE ALL` de `PUBLIC, anon` e `GRANT EXECUTE` apenas para `authenticated, service_role` (validação interna de `ADMIN` via `public.fn_app_user_role()`, além de `service_role` e owner no SQL Editor):
  - `public.fn_resumo_exclusao_turma(p_turma_id integer)` (`STABLE`) — retorna as contagens prévias de remoção (`fichas`, `aplicacoes`, `entrevistas`, `propostas`, `propostas_outra_turma`, `analises_financeiras`, `mesas` e `auditoria_preservada`). Validada em leitura na turma `#1` (`Imersão Executiva - Edição Oficial`): `27` aplicações, `14` propostas, `11` análises financeiras, `0` fichas, `0` entrevistas e `0` mesas (`52` vínculos).
  - `public.fn_excluir_turma_admin(p_turma_id integer)` — remove em transação única na ordem `analises_financeiras` -> `propostas` -> `entrevistas` -> `aplicacoes` -> `fichas` -> `mesas` (faixa `turma_id::bigint * 1000` até `(turma_id::bigint + 1) * 1000`) -> `turmas`, preservando `auditoria_eventos` e registrando resumo em `public.log_auditoria`.

### Frontend (`frontend-react`)
- `src/services/api.js`: adicionada rota `GET /turmas/:id/resumo-exclusao` (`fn_resumo_exclusao_turma`) e atualizada `DELETE /turmas/:id` (`fn_excluir_turma_admin`).
- `src/pages/AdminCohorts.jsx`: `excluirTurma(t)` consulta o resumo real antes de abrir o modal de confirmação com as contagens detalhadas, exibe aviso de registros de outra turma/auditoria preservada e troca `turmaSelecionada` caso a turma ativa seja removida.
- Build local (`npm run build`, `801 ms`): chunks principais `assets/index-D0YSxq9f.js` (`179.064` bytes) e `assets/AdminCohorts-yIrFD68k.js` (`37.142` bytes).

### Deploy em Produção (Cloudflare Workers Static Assets)
- URL: `https://giants-flow.acelerador.workers.dev`
- Versão ativa (`100%`): `de31e8a1-f903-4289-8577-eafb5e8f69e0` (publicada em `2026-12-23T17:37:06.849Z` / `14:37 BRT`, via `npx wrangler deploy` com Wrangler `4.173.1`).
- Versão anterior: `1f8dd2eb-9aa6-4a7a-876a-4859a8e7cfc5` (`2026-12-23T16:36:05.262Z` / `13:36 BRT`).
- Verificação na borda: `index.html` (`Cache-Control: public, must-revalidate, max-age=0`) aponta para `assets/index-D0YSxq9f.js`; ambos `assets/index-D0YSxq9f.js` e `assets/AdminCohorts-yIrFD68k.js` retornando `HTTP 200 (text/javascript)`.

### Pontos de Atenção e Pendências Abertas
- O deploy manual de `de31e8a1-f903-4289-8577-eafb5e8f69e0` utilizou `frontend-react/.env` local, onde `VITE_API_URL` e `VITE_SESSION_TTL_MINUTES` estavam ausentes:
  - `VITE_SESSION_TTL_MINUTES` tende a cair no padrão de `480` min em `session.js`.
  - `VITE_API_URL` caiu no fallback `'/api'` em 3 pontos (`src/pages/Approvals.jsx:L535`, `src/pages/Companies.jsx:L691`, `src/pages/WarRoom.jsx:L238`). Para restaurar `VITE_API_URL`, rodar um build pelo Cloudflare Workers Builds (onde as Build variables estão configuradas) ou adicionar a variável ao `.env` local antes de futuros deploys manuais.
- Checklist pós-deploy pendente:
  - Liberar Redirect URLs no Supabase Auth (`https://giants-flow.acelerador.workers.dev/**`).
  - Atualizar `CORS_ORIGIN` no Render (`https://giants-flow.acelerador.workers.dev`), caso o backend Node continue em uso.

<!-- SYNC_DEPLOY_START -->
## Última Atualização de Produção — Carteira, Exportação 100% Frontend & Blindagem SPA

- **Atualizado em:** 28/12/2026 15:31 (BRT)
- **Branch / Commit (`origin/main`):** `main` @ `32ed31e`
- **URL de Produção (Cloudflare Workers):** `https://giants-flow.acelerador.workers.dev`
- **Cloudflare Version ID ativo:** `aef07cef-ca37-44b7-8e72-7533c0002b6a`
- **Dependência de backend Node (`VITE_API_URL` / `CORS_ORIGIN` no Render):** **Removida** (`0` referências a `VITE_API_URL` em `frontend-react/src`; todas as exportações rodam 100% no frontend via Supabase + SheetJS).

### Entregas incluídas
1. **Carteira e Filtros (`Companies.jsx` e `CashbackCompanies.jsx`):**
   - Seleção do responsável mais recente por empresa (`updated_at` / `created_at` / `id DESC`) com **Especialista (Closer)** + **(Setor)** e **SDR** independentes.
   - Badge `Lead Base` (quando há Closer preenchido) / `Lead Novo` (sem Closer).
   - Filtros combináveis por carteira (`Lead Base` / `Lead Novo`), **Setor / Departamento** (`vendedor_departamento`) e **Especialista (Closer)**.
   - Exportação **Excel (`.xlsx`)** e **CSV** 100% frontend respeitando os filtros ativos, com ordem de colunas **`Especialista (Closer)` | `SDR` | `Setor / Departamento`**.
2. **Exportação Consolidada Financeira (`src/utils/exportarFinanceiro.js`, `Approvals.jsx`, `WarRoom.jsx`):**
   - Remoção das chamadas legadas ao endpoint `/financeiro/exportar-csv` (`VITE_API_URL`).
   - Utilitário compartilhado `exportarConsolidadoFinanceiro` gerando `.xlsx` e `.csv` (PT-BR `;` + BOM) com as 30 colunas originais do financeiro + 4 colunas de carteira (`Classificacao`, `Especialista (Closer)`, `SDR`, `Setor / Departamento`).
3. **Blindagem de Chunks SPA e Cache (`src/utils/chunkRecovery.js`, `src/main.jsx`, `src/App.jsx`, `public/_headers`):**
   - `lazyWithRetry` nas 14 rotas + listeners de `vite:preloadError` (sem `event.preventDefault()` para evitar `undefined.default` no `React.lazy`) e `unhandledrejection`, com trava de 15s no `sessionStorage`.
   - `public/_headers` configurado com `Cache-Control: no-cache, no-store, must-revalidate` em `/*` e `Cache-Control: public, max-age=3600, must-revalidate` (sem `immutable`) em `/assets/*`.

### Commits recentes (`main`)
- `32ed31e` (2026-12-28) ÔÇö fix(spa): corrigir vite:preloadError no chunkRecovery e remover immutable de /assets/*
- `65e8218` (2026-12-28) ÔÇö fix(spa): adicionar recuperacao automatica de chunks apos deploy e ajustar _headers
- `7a3b837` (2026-12-28) ÔÇö chore(exportacao): reordenar colunas para Especialista (Closer), SDR e Setor / Departamento
- `c46a87c` (2026-12-28) ÔÇö docs(contexto): atualizar CONTEXTO_SISTEMA.md com carteira, exportacao 100% frontend e Version ID Cloudflare
- `1692357` (2026-12-28) ÔÇö feat(exportacao): migrar consolidado financeiro Excel/CSV para 100% frontend em Approvals e WarRoom
- `68e1ffd` (2026-12-28) ÔÇö feat(carteira): exibir Especialista (Closer/SDR), filtros de setor e exportacao Excel/CSV em Empresas e Cashback
- `f826a4a` (2026-12-28) ÔÇö docs: atualizar CONTEXTO_SISTEMA.md com 55a4ff4 e versao Cloudflare de31e8a1
- `55a4ff4` (2026-12-23) ÔÇö feat(turmas): permitir exclusao completa por ADMIN via RPC com confirmacao
<!-- SYNC_DEPLOY_END -->

---

## Atualização 2026-12-28 — Polimento Visual, Suíte de Testes Automatizados (Vitest + Playwright) & Pendências

### 1. Polimento Visual Publicado (`frontend-react`)
Telas revisadas e publicadas em produção (`https://giants-flow.acelerador.workers.dev`):
- **Shell Global:** Header, Sidebar e `src/polish.css` (incluindo alinhamento numérico à direita com `tabular-nums` em `table td input[type="number"]`).
- **Operação:** `Home.jsx`, `WarRoom.jsx`, `Companies.jsx` (`/companies`), `Lunch.jsx` (`/lunch`), `Interviews.jsx` (`/interviews`), `Approvals.jsx` (`/approvals`), `CashbackCompanies.jsx` (`/cashback`).
- **Administração:**
  - `AdminUsers.jsx` (`/admin/users`): corrigido typo no botão de submit (`Criar Operaçãor` -> `Criar Operador`).
  - `AdminCompanies.jsx` (`/admin/companies`): refinamento visual e filtros rápidos.
  - `AdminCohorts.jsx` (`/admin/cohorts`): grade de cards ajustada de `minmax(380px, 1fr)` para `minmax(310px, 1fr)` para melhor uso de largura em telas grandes/ultrawide.
  - `AdminRules.jsx` (`/admin/rules`): botões `Atualizar` (produtos) e `Salvar` (regras) padronizados com `minWidth: '86px'` e `whiteSpace: 'nowrap'`.
  - `AuditLogs.jsx` (`/admin/audit`):
    - Fallbacks PT/EN aplicados nas colunas:
      - `tabela`: `log.tabela || log.table_name || '-'`
      - `operacao`: `log.operacao || log.acao || log.action || log.operation`
      - `registro`: `log.registro_id || log.record_id || log.entity_id || '-'`
    - Botão `Ver Diff JSON` / `Ocultar Diff` com `whiteSpace: 'nowrap'`.

### 2. Suíte de Testes Automatizados (`frontend-react/`)
- **Scripts adicionados ao `frontend-react/package.json`:**
  - `npm run test:unit` -> `vitest run`
  - `npm run test:e2e` -> `playwright test`
  - `npm run test:all` -> `npm run test:unit && npm run test:e2e`
  - `npm run test:login` -> `node tests/e2e/salvar-sessao.mjs`
- **Arquivos de configuração:**
  - `frontend-react/vitest.config.js` (ambiente `jsdom`, padrão `tests/unit/**/*.test.{js,jsx}`)
  - `frontend-react/playwright.config.js` (viewport `1440x900`, `baseURL` padrão `https://giants-flow.acelerador.workers.dev`, sobrescrevível por `TEST_BASE_URL`)
  - `frontend-react/.gitignore` atualizado com `tests/e2e/.auth/`, `.env.test`, `playwright-report/`, `test-results/`.
- **Autenticação E2E (Google OAuth):**
  - `src/pages/Login.jsx` utiliza exclusivamente **Google Corporativo OAuth** (`Entrar com Google Corporativo` em modal/popup), sem formulário de e-mail/senha.
  - `tests/e2e/salvar-sessao.mjs` abre o Chromium para login manual único e salva o `storageState` em `tests/e2e/.auth/user.json`.
  - O projeto `autenticado` no `playwright.config.js` é ativado automaticamente quando `tests/e2e/.auth/user.json` existe.
- **Cobertura e Resultados Validados:**
  1. **Unitários (Vitest) — `tests/unit/regras.test.js`:** `3/3` aprovados (`1.98s`)
     - Formatação monetária BRL (`fmtBRL`)
     - Limpeza de prefixo duplicado `CV:` (`limparPrefixoCV`)
     - Mapeamento de colunas de auditoria com fallbacks PT/EN (`mapearLogAuditoria`)
  2. **E2E Público (Playwright) — `tests/e2e/sistema.spec.js`:** `12/12` aprovados (local `http://localhost:4173` em `26.5s` e produção em `31.0s`)
     - Carregamento das 11 rotas principais sem erros de console/JS
     - Ausência de overflow horizontal em `1440x900`
  3. **E2E Autenticado (Playwright) — `fluxos-autenticados.spec.js` + `acoes-avancadas.spec.js`:** `16/16` aprovados (`26.8s`)
     - Todas as 11 rotas protegidas renderizam logadas, sem erro JS e sem overflow horizontal
     - `/admin/users`: abre e fecha o modal `Novo Usuário` sem gravar dados
     - `/admin/companies`: alterna filtros rápidos (`Pagos sem CV`, `Cortesias`, `Todos`) sem erro JS
     - `/admin/audit`: alterna abertura/fechamento de `Ver Diff JSON` / `Ocultar Diff`
     - `/approvals` e `/cashback`: valida download real de `.csv` e `.xlsx`

### 3. Comandos Rápidos de Teste
```powershell
Set-Location 'C:\Projetos\sistema-eventos\codigo\frontend-react'

# Unitarios
npm run test:unit

# Capturar ou renovar sessao Google OAuth (sempre rodar sem TEST_BASE_URL para usar producao)
Remove-Item Env:TEST_BASE_URL -ErrorAction SilentlyContinue
npm run test:login

# E2E autenticado (modais, filtros, Diff JSON e downloads CSV/XLSX)
npm run test:e2e -- --project=autenticado

# Smoke publico contra build local (com npx vite preview --port 4173 em outro terminal)
$env:TEST_BASE_URL = 'http://localhost:4173'
npm run test:e2e -- --project=smoke-publico
```

### 4. Checklist Atualizado & Pendências Abertas
- [x] Cloudflare Workers Builds conectado em `main` (`root: frontend-react`, `npm run build`, `npx wrangler deploy`)
- [x] Build variables configuradas (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SESSION_TTL_MINUTES`)
- [x] Polimento visual publicado em produção
- [x] Suíte Vitest + Playwright (público e autenticado) criada e validada
- [ ] **Supabase Auth (Redirect URLs):** confirmar liberação de `https://giants-flow.acelerador.workers.dev/**` em `Authentication -> URL Configuration`
- [ ] **Auditoria (`/admin/audit`):** validar em produção se `data/hora`, `tabela`, `ação` e `registro` passaram a exibir valores após o patch de fallbacks em `AuditLogs.jsx`
- [ ] **Git:** commitar `CONTEXTO_SISTEMA.md` e os arquivos da suíte de testes (`frontend-react/.gitignore`, `package.json`, `package-lock.json`, `vitest.config.js`, `playwright.config.js`, `tests/`)
