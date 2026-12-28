import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const authFile = path.resolve('tests/e2e/.auth/user.json');
const temSessaoSalva = fs.existsSync(authFile);

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: 1,
  use: {
    baseURL: process.env.TEST_BASE_URL || 'https://giants-flow.acelerador.workers.dev',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  reporter: [['list'], ['html', { open: 'never' }]],
  projects: [
    {
      name: 'smoke-publico',
      testMatch: /sistema\.spec\.js/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    ...(temSessaoSalva
      ? [
          {
            name: 'autenticado',
            testMatch: /(fluxos-autenticados|acoes-avancadas)\.spec\.js/,
            use: {
              ...devices['Desktop Chrome'],
              viewport: { width: 1440, height: 900 },
              storageState: authFile,
            },
          },
        ]
      : []),
  ],
});