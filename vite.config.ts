import { crx } from '@crxjs/vite-plugin';
import react from '@vitejs/plugin-react-swc';
import { defineConfig } from 'vite';
import manifest from './manifest.json';

export default defineConfig(({ command }) => ({
  plugins: [react(), crx({ manifest })],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Source maps help debugging but would ship inside the extension package.
    sourcemap: command === 'serve' || process.env.SOURCEMAP === '1',
    target: 'es2022',
    // Chrome 123+ (our minimum) supports modulepreload natively; the polyfill only adds a fetch().
    modulePreload: { polyfill: false }
  }
}));
