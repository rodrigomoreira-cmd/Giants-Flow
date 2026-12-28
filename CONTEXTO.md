# Contexto Técnico e Operacional — Giants Flow (Sistema de Eventos)

Última atualização: 28/12/2026

## 1. Visão Geral & Repositório
- **Repositório Git:** `rodrigomoreira-cmd/Giants-Flow` (branch `main`)
- **Caminho local (Windows):** `C:\Projetos\sistema-eventos\codigo`
- **Frontend (Root directory no deploy):** `C:\Projetos\sistema-eventos\codigo\frontend-react`
- **URL de produção (Cloudflare Workers):** `[https://giants-flow.acelerador.workers.dev](https://giants-flow.acelerador.workers.dev)`
- **Preferência de automação:** scripts em PowerShell (UTF-8 sem BOM), com backup em `%TEMP%` antes de alterações e validação via `npm run build`.

## 2. Stack & Infraestrutura
- **Frontend:** React + Vite + CSS global de polimento (`src/polish.css`)
- **Hospedagem:** Cloudflare Workers Static Assets (`frontend-react/wrangler.jsonc`, `assets.directory: ./dist`)
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`
- **Backend / Banco de Dados / Auth:** Supabase (`[https://zipqekimxdgxxmccewlg.supabase.co](https://zipqekimxdgxxmccewlg.supabase.co)`)
- **Autenticação:** Google Corporativo OAuth (`@grupoacelerador.com.br`) via modal/popup em `src/pages/Login.jsx` (não há formulário tradicional de e-mail e senha).
- **Exportações financeiras:** 100% no frontend via Supabase + SheetJS (`exportarFinanceiro.js`). Não há mais dependência de `VITE_API_URL` nem de `CORS_ORIGIN` no Render.

## 3. Variáveis de Ambiente (Build Variables — Cloudflare Workers)
- `VITE_SUPABASE_URL` = `[https://zipqekimxdgxxmccewlg.supabase.co](https://zipqekimxdgxxmccewlg.supabase.co)`
- `VITE_SUPABASE_ANON_KEY` = chave anon pública do projeto no Supabase
- `VITE_SESSION_TTL_MINUTES` = `480` (8 horas; padrão do `session.js` se omitido)
- *Observação:* o Vite embute variáveis `VITE_*` apenas no momento do `npm run build`. Após alterar variáveis, é necessário disparar novo build/deploy.

## 4. Telas do Sistema & Ajustes Visuais Aplicados
Todas as telas abaixo passaram por rodada de polimento visual, build e publicação:
- **Shell Global:** Header, Sidebar e `src/polish.css` (incluindo alinhamento numérico à direita com `tabular-nums` para `table td input[type="number"]`).
- **Início (`/`):** `src/pages/Home.jsx`
- **War Room:** `src/pages/WarRoom.jsx`
- **Empresas (`/companies`):** `src/pages/Companies.jsx`
- **Salão & Mesas (`/lunch`):** `src/pages/Lunch.jsx`
- **Entrevistas (`/interviews`):** `src/pages/Interviews.jsx`
- **Aprovações (`/approvals`):** `src/pages/Approvals.jsx`
- **Cashback Empresas (`/cashback`):** `src/pages/CashbackCompanies.jsx`
- **Usuários & Acessos (`/admin/users`):** `src/pages/AdminUsers.jsx`
  - Corrigido typo no botão de submit: `Criar Operaçãor` -> `Criar Operador`.
- **Auditoria de Empresas e CVs (`/admin/companies`):** `src/pages/AdminCompanies.jsx`
- **Turmas & Eventos (`/admin/cohorts`):** `src/pages/AdminCohorts.jsx`
  - Grade de cards ajustada de `repeat(auto-fill, minmax(380px, 1fr))` para `repeat(auto-fill, minmax(310px, 1fr))` para melhor aproveitamento horizontal em telas grandes/ultrawide.
- **Regras Comerciais (`/admin/rules`):** `src/pages/AdminRules.jsx`
  - Botões `Atualizar` (produtos) e `Salvar` (regras) padronizados com `minWidth: '86px'` e `whiteSpace: 'nowrap'`.
- **Trilha de Auditoria (`/admin/audit`):** `src/pages/AuditLogs.jsx`
  - Adicionados fallbacks PT/EN para exibição das colunas:
    - `tabela`: `log.tabela || log.table_name || '-'`
    - `operacao`: `log.operacao || log.acao || log.action || log.operation`
    - `registro`: `log.registro_id || log.record_id || log.entity_id || '-'`
  - Botão `Ver Diff JSON` / `Ocultar Diff` com `whiteSpace: 'nowrap'`.

## 5. Suíte de Testes Automatizados (`frontend-react/`)
### Configuração & Scripts no `package.json`
- `npm run test:unit` -> `vitest run`
- `npm run test:e2e` -> `playwright test`
- `npm run test:all` -> `npm run test:unit && npm run test:e2e`
- `npm run test:login` -> `node tests/e2e/salvar-sessao.mjs`

### Arquivos de Configuração & Proteção no `.gitignore`
- `vitest.config.js` (ambiente `jsdom`, padrão `tests/unit/**/*.test.{js,jsx}`)
- `playwright.config.js` (viewport `1440x900`, `baseURL` padrão `[https://giants-flow.acelerador.workers.dev](https://giants-flow.acelerador.workers.dev)`, sobrescrevível via `TEST_BASE_URL`)
- `frontend-react/.gitignore` atualizado com: `tests/e2e/.auth/`, `.env.test`, `playwright-report/`, `test-results/`.

### Cobertura e Resultados Validados
1. **Unitários (Vitest) — `tests/unit/regras.test.js`:** `3/3 aprovados`
   - Formatação monetária BRL (`fmtBRL`)
   - Limpeza de prefixo duplicado `CV:` (`limparPrefixoCV`)
   - Mapeamento de colunas de auditoria com fallbacks PT/EN (`mapearLogAuditoria`)
2. **E2E Público (Playwright) — `tests/e2e/sistema.spec.js`:** `12/12 aprovados` (local `http://localhost:4173` e produção)
   - Carregamento das 11 rotas principais sem erros de console/exceções JS
   - Ausência de overflow horizontal em desktop `1440x900`
3. **Sessão Autenticada OAuth — `tests/e2e/salvar-sessao.mjs`:**
   - Como o login usa Google OAuth, `npm run test:login` abre o Chromium para login manual (1 vez) e salva o `storageState` em `tests/e2e/.auth/user.json`.
   - O projeto `autenticado` no `playwright.config.js` é ativado automaticamente sempre que `user.json` existe.
4. **E2E Autenticado (Playwright) — `fluxos-autenticados.spec.js` + `acoes-avancadas.spec.js`:** `16/16 aprovados` (`26.8s`)
   - Todas as 11 rotas renderizam logadas, sem erro JS e sem overflow horizontal
   - `/admin/users`: abre e fecha o modal `Novo Usuário` sem gravar dados
   - `/admin/companies`: alterna filtros rápidos (`Pagos sem CV`, `Cortesias`, `Todos`) sem erro JS
   - `/admin/audit`: alterna abertura/fechamento de `Ver Diff JSON` / `Ocultar Diff`
   - `/approvals` e `/cashback`: valida download real de arquivos `.csv` e `.xlsx`

### Comandos Úteis
```powershell
Set-Location 'C:\Projetos\sistema-eventos\codigo\frontend-react'

# Rodar unitarios
npm run test:unit

# Capturar/renovar sessao Google OAuth (1 vez ou quando expirar)
Remove-Item Env:TEST_BASE_URL -ErrorAction SilentlyContinue
npm run test:login

# Rodar testes E2E autenticados em producao
npm run test:e2e -- --project=autenticado

# Rodar smoke publico contra build local (com vite preview --port 4173 ativo em outro terminal)
$env:TEST_BASE_URL = 'http://localhost:4173'
npm run test:e2e -- --project=smoke-publico
```

## 6. Checklist & Pendências Conhecidas
- [x] Repositório conectado ao Cloudflare Workers Builds (`main`, root `frontend-react`)
- [x] Build variables configuradas (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SESSION_TTL_MINUTES`)
- [x] Deploy em produção validado (`npx wrangler deploy`)
- [x] Rodada de polimento visual aplicada em todas as telas principais
- [x] Suíte Vitest + Playwright (público e autenticado) validada
- [ ] **Supabase Auth (Redirect URLs):** confirmar liberação de `[https://giants-flow.acelerador.workers.dev/](https://giants-flow.acelerador.workers.dev/)**` em `Authentication -> URL Configuration`
- [ ] **Git:** garantir commit/push dos arquivos de teste (`frontend-react/.gitignore`, `package.json`, `package-lock.json`, `vitest.config.js`, `playwright.config.js`, `tests/`)
- [ ] **Observação para revisão futura:** checar na Trilha de Auditoria (`/admin/audit`) se os campos de data/hora, tabela, ação e registro estão retornando preenchidos da API/RPC em produção após o patch de fallbacks em `AuditLogs.jsx`
