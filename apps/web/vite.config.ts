import { defineConfig } from 'vite';

// base './' so the build works from any sub-path (GitHub Pages) and inside an Android WebView.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
