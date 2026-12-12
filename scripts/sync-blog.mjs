import { sanitizeHtml } from '../frontend/src/blog/sanitize-html.mjs';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BLOG_SNAPSHOT, SNAPSHOT_VERSION, sha256, validateBlogSnapshot } from './blog-snapshot.mjs';

// Explicit content operation only. Success produces a candidate, not an approval.
export async function syncBlog({ config, snapshot = BLOG_SNAPSHOT, fetchTable = fetch }) {
  const headers = { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` };
  async function table(path) {
    const response = await fetchTable(`${config.url}/rest/v1/${path}`, { headers, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Blog sync failed (${response.status}): ${path.split('?')[0]}`);
    const value = await response.json();
    if (!Array.isArray(value)) throw new Error('Blog sync returned an invalid table response');
    return value;
  }
  const [categories, sourceArticles, sourceRecommendations] = await Promise.all([
    table('categories?select=id,name,slug,parent_id,description,sort_order&order=sort_order.asc,id.asc'),
    table('articles?select=id,title,slug,excerpt,content_html,cover_image_url,cover_image_alt,status,category_id,author_name,seo_title,seo_description,published_at,modified_at,updated_at,view_count&status=eq.published&order=published_at.desc,id.asc'),
    table('article_recommendations?select=article_id,recommended_article_id,sort_order&order=sort_order.asc,article_id.asc,recommended_article_id.asc'),
  ]);
  const articles = sourceArticles.map(article => ({ ...article, content_html: sanitizeHtml(article.content_html || '') }));
  const publishedIds = new Set(articles.map(article => article.id));
  const recommendations = sourceRecommendations.filter(item => publishedIds.has(item.article_id) && publishedIds.has(item.recommended_article_id));
  const next = validateBlogSnapshot({ version: SNAPSHOT_VERSION, categories, articles, recommendations });
  const bytes = `${JSON.stringify(next)}\n`;
  const temporary = `${snapshot}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, snapshot);
  } finally {
    await rm(temporary, { force: true });
  }
  return { version: SNAPSHOT_VERSION, sha256: sha256(bytes), categories: categories.length, articles: articles.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const config = JSON.parse(await readFile('frontend/src/blog/supabase-config.json', 'utf8'));
    const candidate = await syncBlog({ config });
    console.log(`Blog snapshot candidate (editor review required): ${JSON.stringify(candidate)}`);
  } catch (error) {
    // Don't print keys, full request URLs or response bodies on sync failure.
    console.error(`${error.message}. Previous blog snapshot was not replaced.`);
    process.exitCode = 1;
  }
}
