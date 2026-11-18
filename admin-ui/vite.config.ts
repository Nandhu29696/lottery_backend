import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

/**
 * Writes .br and .gz copies of the built scripts and styles (phase A9, performance).
 * backend-node serves them to browsers that accept them (src/admin-ui.ts), so the
 * panel loads fast even when no reverse proxy compresses responses.
 */
function precompress(): Plugin {
  let outDir = '';
  return {
    name: 'chakra-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const dir = path.join(outDir, 'assets');
      for (const name of readdirSync(dir)) {
        if (!/\.(js|css)$/.test(name)) continue;
        const file = path.join(dir, name);
        const body = readFileSync(file);
        if (body.length < 1024) continue;
        writeFileSync(`${file}.br`, brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
        writeFileSync(`${file}.gz`, gzipSync(body, { level: 9 }));
      }
    },
  };
}

/**
 * Admin / agent web panel. `npm run build` writes dist/, which backend-node serves
 * at / (src/admin-ui.ts). `npm run dev` starts a dev server on :5173 that forwards
 * /api and /uploads to the backend on :4000, so the page and the API share one
 * origin exactly as in production (the refresh cookie needs that).
 */
const backend = process.env.CHAKRA_API ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss(), precompress()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: false },
      '/uploads': { target: backend, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
});
