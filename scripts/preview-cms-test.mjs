// Test-only build, no real blog host or credentials. Never write into dist.
import { build, preview, normalizePath } from 'vite';
import { fileURLToPath } from 'node:url';
if (process.env.CMS_LOCAL_FIXTURE !== '1') throw new Error('The local fixture requires CMS_LOCAL_FIXTURE=1.');
const configPath = fileURLToPath(new URL('../frontend/src/blog/supabase-config.json', import.meta.url));
// The release snapshot may contain no publications; this local-only article lets
// browser tests exercise the real catalog, article, and scrollable comparison.
const snapshotPath = fileURLToPath(new URL('../frontend/src/blog/snapshot.json', import.meta.url));
const category = { id: 'math', name: 'Математика', slug: 'math', parent_id: null, sort_order: 0 };
const cells = Array.from({ length: 8 }, (_, i) => '<th>Столбец ' + (i + 1) + '</th>').join('');
const fixtureArticle = { id: 'fixture-article', slug: 'comparison', status: 'published', category_id: category.id,
  title: 'Сравниваем большие числа', excerpt: 'Таблица примеров', author_name: 'Редакция',
  content_html: '<table><tbody><tr>' + cells + '</tr><tr>' + '<td>123456789012345</td>'.repeat(8) + '</tr></tbody></table>' + '<p>Объяснение результата.</p>'.repeat(18),
};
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
      if (normalizePath(id) === normalizePath(snapshotPath)) return JSON.stringify({ version: 1, categories: [category], articles: [fixtureArticle], recommendations: [] });
      if (normalizePath(id) !== normalizePath(configPath)) return;
      replaced = true;
      return JSON.stringify(fake);
    },
  }],
});
if (!replaced) throw new Error('Expected to replace the CMS configuration before serving.');
await preview({ mode: 'demo', build: { outDir }, preview: { host: '127.0.0.1', port, strictPort: true } });
