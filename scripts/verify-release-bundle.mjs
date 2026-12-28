import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readApprovedBlogSnapshot, sha256 } from './blog-snapshot.mjs';

export const RELEASE_RECEIPT = 'work/release-bundle.json';

export function releaseOrigin(env = process.env) {
  let origin;
  try { origin = new URL(env.VITE_API_URL); } catch { /* use the same error below */ }
  assert(origin?.protocol === 'https:' && origin.origin === env.VITE_API_URL, 'Set VITE_API_URL to the expected plain HTTPS origin');
  assert(!env.VITE_API_MODE || env.VITE_API_MODE === 'http', 'Demo or unknown API mode is not allowed in a release build');
  return origin.origin;
}

function sourceRevision() {
  const announced = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (announced && /^[0-9a-f]{40,64}$/.test(announced)) return announced;
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; } // the approved SHA-256 also works in a source archive without .git
}

export async function verifyReleaseBundle({ expectedOrigin = releaseOrigin(), approvedSnapshot } = {}) {
  const snapshot = await readApprovedBlogSnapshot();
  if (approvedSnapshot) assert.deepEqual(snapshot, approvedSnapshot, 'Blog snapshot changed during the build');
  const { httpMode, teachers } = await import('../dist-server/entry-server.js');
  assert(httpMode && teachers.length === 0, 'SSR contains demo tutors');
  const dir = resolve('dist');
  const files = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .map(entry => {
      assert(entry.isFile() || entry.isDirectory(), 'Release contains a non-file asset');
      return entry.isFile() ? relative(dir, resolve(entry.parentPath, entry.name)).split(sep).join('/') : null;
    }).filter(Boolean).sort();
  assert(!files.includes('.vite/manifest.json'), 'Build-only resolver manifest must not be in the release tree');
  const hash = createHash('sha256');
  let clientUsesOrigin = false;
  const bytes = { js: 0, css: 0 };
  for (const file of files) {
    const data = await readFile(resolve(dir, file));
    hash.update(JSON.stringify([file, sha256(data)]) + '\n');
    if (file.endsWith('.js')) {
      bytes.js += data.length;
      assert(!data.includes('toprepet-mock-v5'), `Demo storage implementation in ${file}`);
      for (const fixture of ['olga@mail.ru', 'ekaterina@toprepet.ru', 'admin@toprepet.ru']) {
        assert(!data.includes(fixture), `Demo account fixture in ${file}`);
      }
      if (['"', "'", '`'].some(q => data.includes(q + expectedOrigin + q))) clientUsesOrigin = true;
    }
    if (file.endsWith('.css')) bytes.css += data.length;
  }
  assert(clientUsesOrigin, 'Missing the expected live API origin in the client');
  return { version: 1, commit: sourceRevision(), apiOrigin: expectedOrigin, snapshot, bundle: hash.digest('hex'), files: files.length, bytes, node: process.version };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.includes('--input')) console.log(JSON.stringify({ apiOrigin: releaseOrigin(), snapshot: await readApprovedBlogSnapshot() }));
  else {
    const result = await verifyReleaseBundle();
    console.log(JSON.stringify(result));
    await mkdir('work', { recursive: true });
    await writeFile(RELEASE_RECEIPT, `${JSON.stringify(result, null, 2)}\n`);
  }
}
