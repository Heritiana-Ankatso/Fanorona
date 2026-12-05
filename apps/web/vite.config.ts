import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string };

// base './' so the build works from any sub-path (GitHub Pages) and inside an Android WebView.
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Two pages: the game (index.html) and the learning guide (learn.html).
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), learn: resolve(__dirname, 'learn.html') } },
  },
});
