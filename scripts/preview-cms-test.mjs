// Test-only build, no real blog host or credentials. Never write into dist.
import { build, preview } from 'vite';
import { fileURLToPath } from 'node:url';
if (process.env.CMS_LOCAL_FIXTURE !== '1') throw new Error('The local fixture requires CMS_LOCAL_FIXTURE=1.');
const configPath = fileURLToPath(new URL('../frontend/src/blog/supabase-config.json', import.meta.url));
const outDir = fileURLToPath(new URL('../work/cms-sandbox', import.meta.url));
const port = 4568;
const fake = { url: 'http://127.0.0.1:' + port + '/__cms', publishableKey: 'fixture-only-not-a-real-key' };
let replaced = false;
await build({
  mode: 'demo',
  build: { outDir, emptyOutDir: true },
  plugins: [{
    name: 'cms-isolated-fixture', enforce: 'pre',
    load(id) {
      if (id !== configPath) return;
      replaced = true;
      return JSON.stringify(fake);
    },
  }],
});
if (!replaced) throw new Error('Expected to replace the CMS configuration before serving.');
await preview({ mode: 'demo', build: { outDir }, preview: { host: '127.0.0.1', port, strictPort: true } });
