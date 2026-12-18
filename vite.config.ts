import { defineConfig, type Plugin } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';

/** Dev only: the ?trailer director posts its recording here. */
const trailerSink = (): Plugin => ({
  name: 'trailer-sink',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__trailer', (req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => {
        mkdirSync('trailer', { recursive: true });
        const lang = new URL(req.url ?? '', 'http://x').searchParams.get('lang') === 'ja' ? 'ja' : 'en';
        writeFileSync(`trailer/raw-${lang}.webm`, Buffer.concat(parts));
        res.statusCode = 200; res.end('ok');
      });
    });
  },
});
export default defineConfig({
  plugins: [trailerSink()],
  server: { port: 5199 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    // three.js changes rarely; keep it in its own long-cached chunk
    rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : id.includes('node_modules') ? 'vendor' : undefined) } },
  },
});
