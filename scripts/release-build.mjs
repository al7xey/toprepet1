// Production and CI take the exact same no-network-content build path.
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import './reject-build-fetch.mjs';
import { loadEnv } from 'vite';
import { readApprovedBlogSnapshot } from './blog-snapshot.mjs';
import { releaseOrigin, RELEASE_RECEIPT, verifyReleaseBundle } from './verify-release-bundle.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
await rm(RELEASE_RECEIPT, { force: true });
const expectedOrigin = releaseOrigin(loadEnv('production', process.cwd(), 'VITE_'));
const approvedSnapshot = await readApprovedBlogSnapshot();
const offline = new URL('./reject-build-fetch.mjs', import.meta.url).href;
const nodeOptions = [process.env.NODE_OPTIONS, `--import=${offline}`].filter(Boolean).join(' ');
const run = (...args) => execFileSync(process.execPath, args, {
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: nodeOptions },
});

run('node_modules/typescript/bin/tsc', '--noEmit');
run('scripts/verify-analytics.mjs');
run('node_modules/vite/bin/vite.js', 'build', '--emptyOutDir');
run('node_modules/vite/bin/vite.js', 'build', '--ssr', 'src/app/entry-server.tsx', '--emptyOutDir');
run('scripts/prerender.mjs');
run('scripts/verify-seo.mjs');
// Vite's resolver manifest is consumed by prerender, not by the website.
// It may include machine-specific dependency paths when node_modules is linked.
await rm('dist/.vite/manifest.json');

const result = await verifyReleaseBundle({ expectedOrigin, approvedSnapshot });
await mkdir('work', { recursive: true });
await writeFile(RELEASE_RECEIPT, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result));
