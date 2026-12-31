import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {cloudflare} from '@cloudflare/vite-plugin';
// Build an isolated Worker, assets and queue names. Do not publish until Access
// and staging secrets are configured.
export default defineConfig({
 build:{outDir:'dist/staging'},
 plugins:[react(),tailwindcss(),cloudflare({configPath:'wrangler.staging.jsonc'})]
});
