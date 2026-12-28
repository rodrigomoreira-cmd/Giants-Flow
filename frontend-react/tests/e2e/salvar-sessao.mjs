import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseURL = process.env.TEST_BASE_URL || 'https://giants-flow.acelerador.workers.dev';
const authFile = path.resolve('tests/e2e/.auth/user.json');

fs.mkdirSync(path.dirname(authFile), { recursive: true });

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

console.log(`Abrindo ${baseURL}/login ...`);
console.log('Faca o login com Google Corporativo normalmente no navegador que abriu.');
await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });

// Aguarda ate 3 minutos para voce concluir o login e sair de /login
await page.waitForURL((url) => !/\/login/i.test(url.pathname), { timeout: 180_000 });
await page.waitForTimeout(1500);

await context.storageState({ path: authFile });
console.log(`OK! Sessao salva em: ${authFile}`);

await browser.close();