# Contexto Vivo do Sistema — GIANTS Flow (`sistema-eventos`)

**Última atualização:** 2026-12-10
**Commit base:** `6804b6d` + Fonte Única Supabase, Realtime Global e Auditoria Essencial

## 1. Arquitetura e Fonte Única de Verdade
- **Banco de Dados Único:** Supabase PostgreSQL (`zipqekimxdgxxmccewlg.supabase.co`), plano Free (500 MB disco / 5 GB egress mensal).
- **Conexão Backend (`src/infrastructure/database/connection.js`):** Lê `process.env.DATABASE_URL` como fonte única com SSL automático e contexto RLS via `AsyncLocalStorage`.
- **Escopo Ativo:** Operação central de turmas, fichas, entrevistas, mesas, propostas, aprovações e financeiro/cashback. Eventos de Entrada (Eduzz/Blinket) pausados.

## 2. Otimização de Consumo (Supabase Free)
- **Auditoria Essencial (`public.fn_registrar_auditoria`):** Registra em `log_auditoria` somente o diff JSONB dos campos alterados (`OLD` vs `NEW`), reduzindo o banco de **338 MB** para **~21 MB** (< 4,5% da cota gratuita).

## 3. Sincronização em Tempo Real (Sem Piscar a Tela)
- **Publicação Supabase (`supabase_realtime`):** Habilitada com `REPLICA IDENTITY FULL` em `fichas`, `propostas`, `mesas`, `turmas`.
- **Frontend React:** `<SincronizadorRealtime />` global no `App.jsx` + `useRealtimeListener` em modo silencioso nas 9 telas operacionais (`WarRoom`, `Home`, `Companies`, `CompanyDetail`, `Approvals`, `Interviews`, `InterviewDetail`, `Lunch`, `CashbackCompanies`).

- **[2026-12-10] Migração Supabase:** Schema recriado do zero no projeto \zipqekimxdgxxmccewlg\ via Session Pooler IPv4; serviços Docker \pp_sistema\ e \rontend\ unificados na fonte única.

- **[2026-12-10 17:43] Supabase Ativo e Containers Validados:** Dump importado no projeto \zipqekimxdgxxmccewlg\ via Session Pooler (\ws-0-sa-east-1.pooler.supabase.com\). \pp_sistema\ e \rontend_sistema\ em execução com \DATABASE_URL\ apontando para o Supabase, Realtime habilitado e reload silencioso nas 9 telas operacionais.

- **[2026-12-10 17:43] Limpeza de Eventos Externos no Supabase:** Tabela \public.eventos_externos_participantes\ truncada (~36 MB liberados), mantendo a estrutura e o foco na operação central.

- **[2026-12-10 17:43] Limpeza de Eventos Externos no Supabase:** Tabela \public.eventos_externos_participantes\ truncada (~36 MB liberados), mantendo a estrutura e o foco na operação central.

- **[2026-12-10 17:46] Workflow n8n Operacional (05h):** Sincronização incremental (janela de 30 dias) de \	urmas\ e \ichas\ para o Supabase via lote JSONB com deduplicação intra-lote e filtro \IS DISTINCT FROM\ para preservar auditoria enxuta e Realtime.

- **[2026-12-10 17:49] Repositório GitHub Sincronizado:** Branch \main\ alinhada via rebase e enviada para \odrigomoreira-cmd/Giants-Flow.git\.

- **[2026-12-10 17:50] Preparação de Push GitHub:** Arquivos \.bak\ removidos, alterações de código e contexto consolidadas para envio à branch \main\.

- **[2026-12-10 17:51] Rebase Concluído e Push GitHub:** Rebase sobre 9b1ba84 finalizado e branch main enviada para odrigomoreira-cmd/Giants-Flow.git.

- **[2026-12-15] Expiração de Sessão em Cache:** Implementado controle central em frontend-react/src/lib/session.js (padrão 480 min via VITE_SESSION_TTL_MINUTES) integrado ao Login.jsx e App.jsx com signOut automático no Supabase.
