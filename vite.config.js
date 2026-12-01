import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

export default defineConfig({
  base: '/soundview/',
  server: { open: true },
  // Social crawlers fetch the absolute image URL from the static HTML. Keep
  // that asset at the same path in the Vite build and on branch-based Pages.
  plugins: [{
    name: 'social-preview',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'assets/share.jpg',
        source: readFileSync(new URL('./assets/share.jpg', import.meta.url)) });
    },
  }],
});
