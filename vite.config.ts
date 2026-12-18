import { defineConfig } from 'vite';
export default defineConfig({
  server: { port: 5199 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    // three.js changes rarely; keep it in its own long-cached chunk
    rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : id.includes('node_modules') ? 'vendor' : undefined) } },
  },
});
