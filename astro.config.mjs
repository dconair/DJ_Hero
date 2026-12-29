import { defineConfig } from 'astro/config';

// Rein statische Ausgabe, ausgeliefert über Cloudflare Workers Static Assets
export default defineConfig({
  output: 'static',
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' } },
});
