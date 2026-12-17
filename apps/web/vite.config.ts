import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { writeManifest } from './scripts/web-bundle.mjs';

const version: string = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version;
// Changes with every build: the web app compares it with dist/version.json to offer a reload.
const build = `${version}+${process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'}.${Date.now().toString(36)}`;

/** Writes version.json next to index.html. */
const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, build }) + '\n' });
  },
});

/** Writes web-manifest.json (hash of every built file) once the build is on disk: see scripts/web-bundle.mjs. */
const webManifest = (): Plugin => {
  let outDir = '';
  return {
    name: 'web-manifest',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      writeManifest(outDir, __dirname, { version, build });
    },
  };
};

// base './' so the build works from any sub-path (GitHub Pages) and inside an Android WebView.
export default defineConfig(({ command }) => ({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_ID__: JSON.stringify(command === 'build' ? build : 'dev'),
  },
  plugins: [versionFile(), webManifest()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Two pages: the game (index.html) and the learning guide (learn.html).
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), learn: resolve(__dirname, 'learn.html') } },
  },
}));
