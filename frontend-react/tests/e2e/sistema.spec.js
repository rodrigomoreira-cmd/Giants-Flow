import { test, expect } from '@playwright/test';

const ROTAS = [
  { path: '/', nome: 'Inicio' },
  { path: '/companies', nome: 'Empresas' },
  { path: '/lunch', nome: 'Salao & Mesas' },
  { path: '/interviews', nome: 'Entrevistas' },
  { path: '/approvals', nome: 'Aprovacoes' },
  { path: '/cashback', nome: 'Cashback Empresas' },
  { path: '/admin/users', nome: 'Usuarios & Acessos' },
  { path: '/admin/companies', nome: 'Auditoria de Empresas e CVs' },
  { path: '/admin/cohorts', nome: 'Turmas & Eventos' },
  { path: '/admin/rules', nome: 'Regras Comerciais' },
  { path: '/admin/audit', nome: 'Trilha de Auditoria' },
];

test.describe('Suite E2E - Verificacao Completa do Sistema', () => {
  for (const rota of ROTAS) {
    test(`Rota ${rota.nome} (${rota.path}) carrega sem erros de JS/Console`, async ({ page }) => {
      const errosConsole = [];
      const errosPagina = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') errosConsole.push(msg.text());
      });
      page.on('pageerror', (err) => {
        errosPagina.push(String(err));
      });

      const resp = await page.goto(rota.path, { waitUntil: 'domcontentloaded' });
      expect(resp?.status(), `Status HTTP invalido em ${rota.path}`).toBeLessThan(400);

      // Aguarda renderizacao inicial do React
      await page.waitForTimeout(1200);
      const corpo = await page.locator('body').innerText();
      expect(corpo.trim().length, `Tela ${rota.path} renderizou vazia`).toBeGreaterThan(0);

      expect(errosPagina, `Excecoes nao tratadas em ${rota.path}: ${errosPagina.join(' | ')}`).toEqual([]);
      expect(
        errosConsole.filter((e) => !e.includes('favicon')),
        `Erros de console em ${rota.path}: ${errosConsole.join(' | ')}`
      ).toEqual([]);
    });
  }

  test('Valida ausencia de overflow horizontal em desktop (1440x900)', async ({ page }) => {
    for (const rota of ROTAS) {
      await page.goto(rota.path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(600);
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
      });
      expect(overflow, `Overflow horizontal detectado em ${rota.path}`).toBe(false);
    }
  });
});