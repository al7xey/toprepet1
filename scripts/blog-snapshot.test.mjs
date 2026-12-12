import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readApprovedBlogSnapshot, sha256, validateBlogSnapshot } from './blog-snapshot.mjs';
import { syncBlog } from './sync-blog.mjs';
import { releaseOrigin } from './verify-release-bundle.mjs';

const category = { id: 'rubric-1', slug: 'fixture', name: 'Тестовая рубрика', parent_id: null, sort_order: 0 };
const article = { id: 'article-1', slug: 'fixture-article', title: 'Тестовый разбор', content_html: '<p>Задача</p>',
  status: 'published', category_id: category.id };
const data = { version: 1, categories: [category], articles: [article], recommendations: [] };
const config = { url: 'https://blog.fixture.invalid', publishableKey: 'fixture-only' };

async function temp(t, initial = data) {
  const dir = await mkdtemp(join(tmpdir(), 'tr-blog-snapshot-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'snapshot.json');
  const bytes = JSON.stringify(initial);
  await writeFile(file, bytes);
  return { dir, file, bytes, approvedHash: sha256(bytes) };
}

test('отдельно подтверждённый хэш открывает только точные байты версии', async t => {
  const { file, bytes, approvedHash } = await temp(t);
  await assert.rejects(readApprovedBlogSnapshot({ file, approvedHash: '' }), /editor-approved/);
  assert.deepEqual(await readApprovedBlogSnapshot({ file, approvedHash }),
    { version: 1, sha256: approvedHash, articles: 1, categories: 1, recommendations: 0 });
  await writeFile(file, bytes + '\n');
  await assert.rejects(readApprovedBlogSnapshot({ file, approvedHash }), /differs from the approved version/);
});

test('прямой отказ синхронизации не трогает утверждённый локальный снимок', async t => {
  const { dir, file, bytes, approvedHash } = await temp(t);
  await assert.rejects(syncBlog({ config, snapshot: file, fetchTable: async () => ({ ok: false, status: 503 }) }), /Blog sync failed \(503\)/);
  assert.equal(await readFile(file, 'utf8'), bytes);
  assert.deepEqual(await readdir(dir), ['snapshot.json']);
  assert.equal((await readApprovedBlogSnapshot({ file, approvedHash })).articles, 1);
});

test('успешная синхронизация создаёт очищенного кандидата, но не утверждает его', async t => {
  const { file, approvedHash } = await temp(t);
  const receipts = [];
  const result = await syncBlog({ config, snapshot: file, fetchTable: async url => {
    receipts.push(new URL(url).pathname);
    if (url.includes('/categories?')) return { ok: true, json: async () => [category] };
    if (url.includes('/articles?')) return { ok: true, json: async () => [{ ...article, content_html: '<p onclick="test()">Обновили</p>' }] };
    return { ok: true, json: async () => [{ article_id: article.id, recommended_article_id: 'not-published' }] };
  } });
  assert.equal(receipts.length, 3);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).articles[0].content_html, '<p>Обновили</p>');
  await assert.rejects(readApprovedBlogSnapshot({ file, approvedHash }), /differs from the approved version/);
  assert.equal((await readApprovedBlogSnapshot({ file, approvedHash: result.sha256 })).articles, 1);
});

test('ошибочный формат, циклическая рубрика, черновик и неочищенный HTML не проходят', () => {
  assert.throws(() => validateBlogSnapshot({ ...data, version: 2 }), /unsupported version/);
  assert.throws(() => validateBlogSnapshot({ ...data, categories: [{ ...category, parent_id: category.id }] }), /cycle/);
  assert.throws(() => validateBlogSnapshot({ ...data, articles: [{ ...article, status: 'draft' }] }), /unpublished/);
  assert.throws(() => validateBlogSnapshot({ ...data, articles: [{ ...article, content_html: '<script>fixture</script>' }] }), /not sanitized/);
});

test('публикационная сборка не принимает демо, HTTP или адрес с путём', () => {
  const VITE_API_URL = 'https://api.release.invalid';
  assert.equal(releaseOrigin({ VITE_API_URL }), VITE_API_URL);
  for (const bad of [VITE_API_URL + '/v1', VITE_API_URL + '/', 'http://api.release.invalid', undefined]) {
    assert.throws(() => releaseOrigin({ VITE_API_URL: bad }), /plain HTTPS origin/);
  }
  assert.throws(() => releaseOrigin({ VITE_API_URL, VITE_API_MODE: 'demo' }), /not allowed/);
});

test('офлайн-проверка отклоняет даже перехваченный сетевой запрос', () => {
  const preload = new URL('./reject-build-fetch.mjs', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--import', preload, '-e', "fetch('https://fixture.invalid').catch(() => {})"]);
  assert.equal(result.status, 1);
});
