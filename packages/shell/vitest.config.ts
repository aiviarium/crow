import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { solidAliases, solidTsx } from '../kit/vitest.config.js';

const kit = (p: string) => fileURLToPath(new URL(`../kit/src/${p}`, import.meta.url));

export default defineConfig({
  plugins: [solidTsx],
  resolve: {
    alias: [
      ...solidAliases,
      // The kit from its sources, so the tests need no build.
      { find: /^@crow\/kit$/, replacement: kit('index.ts') },
      { find: /^@crow\/kit\/(.*)\.js$/, replacement: kit('$1') },
    ],
  },
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    testTimeout: 30000,
    hookTimeout: 120000,
    server: { deps: { inline: [/@ui-sdk\//, /solid-js/, /@solidjs\//] } },
  },
});
