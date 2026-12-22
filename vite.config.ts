import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { target: 'chrome100', assetsInlineLimit: 0 },
  server: { proxy: { '/village/api': { target: 'https://theaidigest.org', changeOrigin: true } } },
});
