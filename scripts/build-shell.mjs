// Bundles the parts Vite does not: Electron's two entry points and Android's background check.
import { build } from 'esbuild';
const common = { bundle: true, minify: true, legalComments: 'none', logLevel: 'info' };
await Promise.all([
  build({ ...common, entryPoints: ['electron/main.ts', 'electron/preload.ts'], outdir: 'dist-electron', outExtension: { '.js': '.cjs' }, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/platform/headless.ts'], outfile: 'public/headless.js', format: 'iife', target: 'chrome90' }),
]);
