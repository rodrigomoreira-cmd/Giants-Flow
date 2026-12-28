import { test, expect } from '@playwright/test';

const TELAS = [
  { path: '/', titulo: /Início|Visão Geral|War Room|Giants/i },
  { path: '/companies', titulo: /Empresas/i, busca: true },
  { path: '/lunch', titulo: /Salão|Mesas|Almoço/i },
  { path: '/interviews', titulo: /Entrevistas/i, busca: true },
  { path: '/approvals', titulo: /Fila de Aprovações|Aprovações/i, busca: true, exportBotoes: ['Exportar Excel', 'Exportar CSV'] },
  { path: '/cashback', titulo: /Cashback/i, busca: true, exportBotoes: ['Exportar Excel', 'Exportar CSV'] },
  { path: '/admin/users', titulo: /Gestão de Operadores|Usuários/i, busca: true, botoes: ['Novo Usuário'] },
  { path: '/admin/companies', titulo: /Auditoria de Empresas|CVs de Almoço/i, busca: true },
  { path: '/admin/cohorts', titulo: /Turmas & Eventos|Turmas/i, busca: true },
  { path: '/admin/rules', titulo: /Catálogo de Produtos|Regras Comerciais/i },
  { path: '/admin/audit', titulo: /Trilha de Auditoria/i },
];

test.describe('Fluxos Autenticados - Acoes Reais por Tela', () => {
  for (const tela of TELAS) {
    test(`${tela.path} renderiza logado, sem erro e sem overflow`, async ({ page }) => {
      const errosPagina = [];
      page.on('pageerror', (err) => errosPagina.push(String(err)));

      await page.goto(tela.path, { waitUntil: 'domcontentloaded' });
      await expect(page).not.toHaveURL(/\/login/i, { timeout: 15_000 });
      await page.waitForTimeout(1200);

      const textoBody = await page.locator('body').innerText();
      expect(textoBody, `Conteudo esperado nao encontrado em ${tela.path}`).toMatch(tela.titulo);

      // Testa campo de busca (se existir na tela)
      if (tela.busca) {
        const inputBusca = page.locator('input[type="search"], input[placeholder*="Pesquisar" i], input[placeholder*="Buscar" i]').first();
        if (await inputBusca.isVisible().catch(() => false)) {
          await inputBusca.fill('TESTE_AUTOMATIZADO_XYZ');
          await page.waitForTimeout(300);
          await inputBusca.fill('');
          await page.waitForTimeout(300);
        }
      }

      // Confirma presenca de botoes de acao/exportacao
      for (const label of [...(tela.exportBotoes || []), ...(tela.botoes || [])]) {
        await expect(page.getByRole('button', { name: new RegExp(label, 'i') }).first()).toBeVisible({ timeout: 10_000 });
      }

      // Confirma ausencia de overflow horizontal em 1440x900
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
      });
      expect(overflow, `Overflow horizontal detectado em ${tela.path}`).toBe(false);
      expect(errosPagina, `Excecoes JS em ${tela.path}: ${errosPagina.join(' | ')}`).toEqual([]);
    });
  }
});