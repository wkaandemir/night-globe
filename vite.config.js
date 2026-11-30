import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  server: { port: 5199, strictPort: true, open: false },
  build: {
    outDir: 'dist',
    rollupOptions: { input: { demo: resolve(import.meta.dirname, 'demo/index.html') } },
  },
  test: { include: ['test/**/*.test.js'] },
});
