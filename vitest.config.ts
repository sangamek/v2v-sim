import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 120_000,
    css: { include: [/style\.css/] }, // lets the CSS guard test read style.css via ?raw
  },
});
