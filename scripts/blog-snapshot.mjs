import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { sanitizeHtml } from '../frontend/src/blog/sanitize-html.mjs';

export const BLOG_SNAPSHOT = 'frontend/src/blog/snapshot.json';
export const SNAPSHOT_VERSION = 1;
export const sha256 = value => createHash('sha256').update(value).digest('hex');

const present = value => typeof value === 'string' && value.trim().length > 0;
const slug = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(value);
const record = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const requireValid = (ok, message) => { if (!ok) throw new Error(`Blog snapshot: ${message}`); };

export function validateBlogSnapshot(data) {
  requireValid(record(data) && data.version === SNAPSHOT_VERSION, 'unsupported version');
  for (const key of ['articles', 'categories', 'recommendations']) {
    requireValid(Array.isArray(data[key]) && data[key].every(record), `invalid ${key}`);
  }
  const categories = new Map(), articles = new Set(), paths = new Set(), articleSlugs = new Set();
  for (const category of data.categories) {
    requireValid(present(category.id) && !categories.has(category.id) && present(category.name) && slug(category.slug)
      && (category.parent_id === null || present(category.parent_id)) && Number.isFinite(category.sort_order), 'invalid or duplicate category');
    categories.set(category.id, category);
  }
  for (const category of categories.values()) {
    const seen = new Set(), segments = [];
    let current = category;
    while (current) {
      requireValid(!seen.has(current.id) && segments.length < 8, 'category cycle or path too deep');
      seen.add(current.id);
      segments.unshift(current.slug.toLowerCase());
      if (current.parent_id === null) break;
      current = categories.get(current.parent_id);
      requireValid(current, 'unknown parent category');
    }
    const route = segments.join('/');
    requireValid(!paths.has(route), 'duplicate category URL');
    paths.add(route);
  }
  for (const article of data.articles) {
    requireValid(present(article.id) && !articles.has(article.id) && present(article.title) && slug(article.slug)
      && !articleSlugs.has(article.slug.toLowerCase()) && article.status === 'published'
      && categories.has(article.category_id) && typeof article.content_html === 'string', 'invalid, duplicate or unpublished article');
    requireValid(article.content_html === sanitizeHtml(article.content_html), 'article HTML was not sanitized');
    articles.add(article.id);
    articleSlugs.add(article.slug.toLowerCase());
  }
  for (const item of data.recommendations) {
    requireValid(articles.has(item.article_id) && articles.has(item.recommended_article_id)
      && Number.isFinite(item.sort_order), 'invalid article recommendation');
  }
  return data;
}

export async function readApprovedBlogSnapshot({ file = BLOG_SNAPSHOT, approvedHash = process.env.BLOG_SNAPSHOT_APPROVED_SHA256 } = {}) {
  requireValid(typeof approvedHash === 'string' && /^[0-9a-f]{64}$/.test(approvedHash),
    'set BLOG_SNAPSHOT_APPROVED_SHA256 to the editor-approved SHA-256; build stopped without contacting Supabase');
  const bytes = await readFile(file);
  const digest = sha256(bytes);
  requireValid(digest === approvedHash, 'SHA-256 differs from the approved version; restore it or stop the release');
  const { version, articles, categories, recommendations } = validateBlogSnapshot(JSON.parse(bytes));
  return { version, sha256: digest, articles: articles.length, categories: categories.length, recommendations: recommendations.length };
}
