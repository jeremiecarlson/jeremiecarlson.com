import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000, // CI draws WebGL in software, which is slow
  webServer: { command: 'pnpm build && pnpm preview --port 4199', port: 4199 },
  use: { baseURL: 'http://localhost:4199' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
})
