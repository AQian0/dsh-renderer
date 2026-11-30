/**
 * Vite+ client bundle configuration.
 *
 * Bundles `src/client.ts` and its browser modules (`src/client/*`, `src/shared/*`)
 * into a single classic-script anonymous IIFE at `lib/client.js` with zero
 * top-level `import`/`export` statements and zero leaked globals.
 *
 * @module vite.client.config
 */
import { defineConfig } from 'vite-plus';

export default defineConfig({
  logLevel: 'warn',
  build: {
    outDir: 'lib',
    emptyOutDir: false,
    minify: 'oxc',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    target: 'es2022',
    rollupOptions: {
      input: 'src/client.ts',
      output: {
        format: 'iife',
        entryFileNames: 'client.js',
        strict: true,
      },
    },
  },
});
