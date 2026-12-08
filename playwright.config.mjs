// Browser smoke test: the built site in headless Chromium. `npm run test:e2e` builds, serves and tests.
import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 600_000,
  use: {baseURL: 'http://localhost:4173/', viewport: {width: 1500, height: 950},
    launchOptions: process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {}},
  webServer: {command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/', reuseExistingServer: true, timeout: 60_000},
});
