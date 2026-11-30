/**
 * Vite+ toolchain configuration.
 *
 * `vite-plus` supplies the local formatter (Oxfmt), linter (Oxlint), and test
 * runner (Vitest + v8 coverage), so the `fmt`, `lint`, and `test` blocks below
 * are the single source of truth. Run them through `vp fmt` / `vp lint` /
 * `vp check` / `vp test` (or `vp run ...`); package builds stay on `tsc`.
 *
 * @module vite.config
 */
import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    // Format at 120 columns, single quotes, semicolons. Oxfmt reads
    // .editorconfig for indentation and line endings.
    printWidth: 120,
    singleQuote: true,
  },
  lint: {
    // Oxlint's native default set (unicorn/oxc/typescript) plus ESM import checks.
    plugins: ['unicorn', 'typescript', 'oxc', 'import'],
  },
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // `client.ts` and `src/client/*` are bundled by vite.client.config.ts as a
      // classic browser IIFE script and exercised via node:vm in build.test.ts.
      exclude: ['src/client.ts', 'src/client/**'],
      reporter: ['text', 'html'],
    },
  },
});
