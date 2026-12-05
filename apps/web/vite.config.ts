import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// base './' so the build works from any sub-path (GitHub Pages) and inside an Android WebView.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Two pages: the game (index.html) and the learning guide (learn.html).
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), learn: resolve(__dirname, 'learn.html') } },
  },
});
