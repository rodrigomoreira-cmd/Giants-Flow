import { test as setup, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const authFile = path.resolve('tests/e2e/.auth/user.json');

setup('autenticar no sistema e salvar storageState', async ({ page }) => {
  const email = process.env.TEST_EMAIL;
  const password = process.env.TEST_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'Defina TEST_EMAIL e TEST_PASSWORD antes de rodar os testes autenticados.'
    );
  }

  fs.mkdirSync(path.dirname(authFile), { recursive: true });

  await page.goto('/login', { waitUntil: 'domcontentloaded' });

  const inputEmail = page.locator('input[type="email"], input[name*="email" i], input[placeholder*="email" i]').first();
  const inputPass = page.locator('input[type="password"]').first();

  await expect(inputEmail).toBeVisible({ timeout: 15_000 });
  await inputEmail.fill(email);
  await inputPass.fill(password);

  const btnSubmit = page.locator('button[type="submit"], button:has-text("Entrar"), button:has-text("Acessar"), button:has-text("Login")').first();
  await btnSubmit.click();

  // Aguarda sair da tela de login / carregar menu principal
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 20_000 });
  await page.waitForTimeout(1000);

  await page.context().storageState({ path: authFile });
});