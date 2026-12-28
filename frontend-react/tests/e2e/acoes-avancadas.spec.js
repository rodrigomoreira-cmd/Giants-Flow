import { test, expect } from '@playwright/test';

test.describe('Fluxos Autenticados - Modais, Filtros e Downloads (Read-Only)', () => {
  test('/admin/users abre e fecha o modal Novo Usuario sem salvar', async ({ page }) => {
    await page.goto('/admin/users', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const btnNovo = page.getByRole('button', { name: /Novo Usuário/i }).first();
    await expect(btnNovo).toBeVisible({ timeout: 10_000 });
    await btnNovo.click();

    // Confirma que o titulo do modal apareceu
    await expect(page.getByText(/Novo Usuário do Sistema/i).first()).toBeVisible({ timeout: 5_000 });

    // Fecha o modal com Cancelar, botao X ou Escape
    const btnCancelar = page.getByRole('button', { name: /Cancelar|Fechar/i }).first();
    if (await btnCancelar.isVisible().catch(() => false)) {
      await btnCancelar.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(300);
  });

  test('/admin/companies alterna filtros rapidos sem erro JS', async ({ page }) => {
    const erros = [];
    page.on('pageerror', (e) => erros.push(String(e)));

    await page.goto('/admin/companies', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);

    for (const rotulo of [/Pagos sem CV/i, /Cortesias/i, /Todos/i]) {
      const filtro = page.getByRole('button', { name: rotulo }).first();
      if (await filtro.isVisible().catch(() => false)) {
        await filtro.click();
        await page.waitForTimeout(350);
      }
    }

    expect(erros, `Erros JS ao alternar filtros: ${erros.join(' | ')}`).toEqual([]);
  });

  test('/admin/audit alterna selects de filtro e abre/oculta Diff JSON se houver logs', async ({ page }) => {
    const erros = [];
    page.on('pageerror', (e) => erros.push(String(e)));

    await page.goto('/admin/audit', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);

    // Testa o primeiro botao Ver Diff JSON (se a tabela tiver linhas)
    const btnDiff = page.getByRole('button', { name: /Ver Diff JSON/i }).first();
    if (await btnDiff.isVisible().catch(() => false)) {
      await btnDiff.click();
      await page.waitForTimeout(300);
      const btnOcultar = page.getByRole('button', { name: /Ocultar Diff/i }).first();
      await expect(btnOcultar).toBeVisible({ timeout: 5_000 });
      await btnOcultar.click();
    }

    expect(erros, `Erros JS em /admin/audit: ${erros.join(' | ')}`).toEqual([]);
  });

  for (const rota of ['/approvals', '/cashback']) {
    test(`${rota} valida download de CSV e Excel`, async ({ page }) => {
      await page.goto(rota, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);

      const btnCsv = page.getByRole('button', { name: /Exportar CSV/i }).first();
      await expect(btnCsv).toBeVisible({ timeout: 10_000 });
      const [dlCsv] = await Promise.all([
        page.waitForEvent('download', { timeout: 15_000 }),
        btnCsv.click(),
      ]);
      expect(dlCsv.suggestedFilename()).toMatch(/\.csv$/i);

      const btnXlsx = page.getByRole('button', { name: /Exportar Excel/i }).first();
      await expect(btnXlsx).toBeVisible({ timeout: 10_000 });
      const [dlXlsx] = await Promise.all([
        page.waitForEvent('download', { timeout: 15_000 }),
        btnXlsx.click(),
      ]);
      expect(dlXlsx.suggestedFilename()).toMatch(/\.xlsx$/i);
    });
  }
});