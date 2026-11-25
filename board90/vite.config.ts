import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error plain ESM module without types
import { handleAI } from './server/ai.mjs';

/** Dev-only: serve /api/ai from the Vite server so the OpenAI key stays server-side. */
function aiDevApi(): Plugin {
  return {
    name: 'board90-ai',
    configureServer(server) {
      server.middlewares.use('/api/ai', async (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
        let raw = '';
        req.on('data', (c) => (raw += c));
        req.on('end', async () => {
          try {
            const out = await handleAI(JSON.parse(raw || '{}'));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String((e as Error).message || e) }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), aiDevApi()],
  // The Android build (scripts/build-apk.cjs) sets BOARD90_TARGET=android: separate output folder, and the
  // OpenAI key (scrambled) is baked in. Web and desktop builds never contain it.
  define: { __BOARD90_EMBEDDED__: JSON.stringify(process.env.BOARD90_TARGET === 'android' ? process.env.BOARD90_EMBED || '' : '') },
  build: { outDir: process.env.BOARD90_TARGET === 'android' ? 'dist-android' : 'dist', chunkSizeWarningLimit: 4000 },
  test: { environment: 'node' },
} as never);
