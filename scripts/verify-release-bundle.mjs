// CI input is a reviewed git snapshot. Never consult Supabase or third-party keys during the build.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { sanitizeHtml } from '../src/blog/sanitize-html.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const name = 'src/blog/snapshot.json';
const current = await readFile(name);
const snapshot = JSON.parse(current);
assert.equal(sha(current), sha(execFileSync('git', ['show', 'HEAD:' + name], { maxBuffer: 64 * 1024 * 1024 })),
  'Blog snapshot differs from the version reviewed in git');
for (const key of ['articles', 'categories', 'recommendations']) assert(Array.isArray(snapshot[key]), key);
for (const article of snapshot.articles) {
  assert.equal(article.status, 'published');
  assert.equal(sanitizeHtml(article.content_html), article.content_html, 'Unsafe or stale article HTML');
}
const origin = new URL(process.env.VITE_API_URL);
assert.equal(origin.protocol, 'https:');
assert.equal(origin.origin, process.env.VITE_API_URL, 'Expected a plain HTTPS origin');
assert.notEqual(process.env.VITE_API_MODE, 'demo');
if (process.argv[2] !== '--input') {
  const { httpMode, teachers } = await import('../dist-server/entry-server.js');
  assert(httpMode && teachers.length === 0, 'SSR contains demo tutors');
  const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(entry => entry.parentPath + '/' + entry.name).sort();
  const hash = createHash('sha256');
  let clientUsesOrigin = false;
  const bytes = { js: 0, css: 0 };
  for (const file of files) {
    const data = await readFile(file);
    hash.update(JSON.stringify([file, sha(data)]));
    if (file.endsWith('.js')) {
      bytes.js += data.length;
      if (['"', "'", '`'].some(q => data.includes(q + origin.origin + q))) clientUsesOrigin = true;
    }
    if (file.endsWith('.css')) bytes.css += data.length;
  }
  assert(clientUsesOrigin, 'Missing HTTP origin in client');
  console.log(JSON.stringify({ commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    snapshot: sha(current), bundle: hash.digest('hex'), files: files.length, bytes, node: process.version }));
}
