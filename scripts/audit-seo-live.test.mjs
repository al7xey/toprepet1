import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('./audit-seo-live.mjs', import.meta.url));
const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const indexPath = '/sitemap.xml';
const staticPath = '/sitemap-static.xml';
const profilesPath = '/sitemap-live/profiles.xml';
const topicsPath = '/sitemap-live/topics.xml';
const knownMaps = [staticPath, profilesPath, topicsPath];
const homePath = '/';
const profilePath = '/teachers/sample-tutor/';
const topicPath = '/learn/physics/sample-topic/';
const topicExtraPath = '/learn/physics/another-topic/';

const xml = (root, entries) =>
  `<?xml version='1.0' encoding='utf-8'?>\n<${root} xmlns="${namespace}">${entries}</${root}>`;
const sitemap = (paths, origin, type = 'url') =>
  xml(
    type === 'url' ? 'urlset' : 'sitemapindex',
    paths
      .map((path) => `<${type}><loc>${origin}${path}</loc></${type}>`)
      .join('\n'),
  );
const html = (path, origin) =>
  `<title>Заголовок</title><link rel="canonical" href="${origin}${path}"><meta name="description" content="Описание"><main><h1>Страница</h1></main>`;
const spa = '<title>Оболочка</title><main id="root"></main>';
const body = (text, type = 'text/html', status = 200) => ({
  text,
  status,
  headers: { 'content-type': type },
});

async function runAudit(t, mutate, args = []) {
  const calls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const routes = new Map();
  const server = createServer((request, response) => {
    calls.push(request.url);
    const reply =
      routes.get(request.url) ?? body('Not found', 'text/plain', 404);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    setTimeout(() => {
      inFlight--;
      response.writeHead(reply.status, reply.headers);
      response.end(reply.text);
    }, 8);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const cwd = await mkdtemp(join(tmpdir(), 'tr-seo-audit-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  routes.set(
    indexPath,
    body(sitemap(knownMaps, origin, 'sitemap'), 'application/xml'),
  );
  routes.set(
    staticPath,
    body(
      xml(
        'urlset',
        `<url><loc>${origin}/</loc><lastmod>2026-12-11</lastmod></url>`,
      ),
      'text/xml',
    ),
  );
  routes.set(
    profilesPath,
    body(sitemap([profilePath], origin), 'application/xml; charset=utf-8'),
  );
  routes.set(
    topicsPath,
    body(sitemap([topicPath, topicExtraPath], origin), 'application/xml'),
  );
  routes.set(homePath, body(html(homePath, origin)));
  for (const path of [profilePath, topicPath, topicExtraPath])
    routes.set(path, body(spa));
  mutate?.(routes, origin);

  let status = 0;
  try {
    await exec(process.execPath, [cli, origin, ...args], {
      cwd,
      timeout: 15_000,
    });
  } catch (error) {
    if (typeof error.code !== 'number') throw error;
    status = error.code;
  }
  const report = JSON.parse(
    await readFile(join(cwd, 'outputs', 'seo-live-audit.json'), 'utf8'),
  );
  return { status, report, calls, maxInFlight };
}

test('walks an index to audit the static page and the actual profile/topic URLs separately', async (t) => {
  const { status, report, calls } = await runAudit(t, null, ['--require-live']);
  assert.equal(report.requireLive, true);
  assert.equal(status, 0);
  assert.deepEqual(report.problems, []);
  assert.deepEqual(
    report.sitemaps.map(({ path, entries }) => [path, entries]),
    [
      [indexPath, 3],
      [staticPath, 1],
      [profilesPath, 1],
      [topicsPath, 2],
    ],
  );
  assert.deepEqual(
    report.records.map(({ path }) => path),
    [homePath],
  );
  assert.deepEqual(
    report.dynamic.map(({ path, kind, status, hydrationRequired }) => [
      path,
      kind,
      status,
      hydrationRequired,
    ]),
    [
      [profilePath, 'profiles', 200, true],
      [topicPath, 'topics', 200, true],
      [topicExtraPath, 'topics', 200, true],
    ],
  );
  for (const path of [profilePath, topicPath, topicExtraPath])
    assert(calls.includes(path));
});

test('accepts a legacy plain sitemap without claiming live lists were checked', async (t) => {
  const { status, report, calls } = await runAudit(t, (routes, origin) => {
    routes.set(indexPath, body(sitemap([homePath], origin), 'application/xml'));
  });
  assert.equal(status, 0);
  assert.deepEqual(report.dynamic, []);
  assert.deepEqual(
    report.sitemaps.map(({ path, entries }) => [path, entries]),
    [[indexPath, 1]],
  );
  assert(!calls.includes(profilesPath));
});

test('reports an empty live list explicitly and allows it when other pages exist', async (t) => {
  const { status, report } = await runAudit(t, (routes) => {
    routes.set(
      topicsPath,
      body(`<urlset xmlns="${namespace}" />`, 'application/xml'),
    );
  });
  assert.equal(status, 0);
  assert.equal(
    report.sitemaps.find(({ path }) => path === topicsPath).entries,
    0,
  );
  assert.deepEqual(
    report.dynamic.map(({ path }) => path),
    [profilePath],
  );
});

test('launch mode rejects a flat root or an empty live child', async (t) => {
  const cases = [
    [
      (routes, origin) =>
        routes.set(
          indexPath,
          body(sitemap([homePath], origin), 'application/xml'),
        ),
      'live sitemap index required',
    ],
    [
      (routes) =>
        routes.set(topicsPath, body(xml('urlset', ''), 'application/xml')),
      'live sitemap is empty',
    ],
  ];
  for (const [mutate, expected] of cases) {
    const { status, report } = await runAudit(t, mutate, ['--require-live']);
    assert.equal(status, 1);
    assert(report.problems.some((item) => item.includes(expected)));
  }
});

test('fails if the static child is empty or the live index is incomplete', async (t) => {
  const { status, report, calls } = await runAudit(t, (routes, origin) => {
    routes.set(staticPath, body(xml('urlset', ''), 'application/xml'));
    routes.set(
      indexPath,
      body(
        sitemap([staticPath, profilesPath], origin, 'sitemap'),
        'application/xml',
      ),
    );
  });
  assert.equal(status, 1);
  assert(
    report.problems.some((item) => item.includes('static sitemap is empty')),
  );
  assert(
    report.problems.some((item) => item.includes('missing topics sitemap')),
  );
  assert(!calls.includes(topicsPath));
});

test('fails on zero canonical pages, even with well-formed XML', async (t) => {
  const { status, report } = await runAudit(t, (routes) => {
    for (const path of knownMaps)
      routes.set(path, body(xml('urlset', ''), 'application/xml'));
  });
  assert.equal(status, 1);
  assert(report.problems.some((item) => item.includes('No page URLs')));
});

test('fails if the root is an HTML shell, is unavailable or has malformed XML', async (t) => {
  for (const [label, root, expected] of [
    ['HTML 200', body(spa), 'expected XML'],
    ['503', body('Unavailable', 'text/plain', 503), 'HTTP 503'],
    [
      'missing close',
      body(xml('urlset', '<url><loc></url>'), 'application/xml'),
      'malformed sitemap',
    ],
  ]) {
    await t.test(label, async (subtest) => {
      const { status, report } = await runAudit(subtest, (routes) =>
        routes.set(indexPath, root),
      );
      assert.equal(status, 1);
      assert(report.problems.some((item) => item.includes(expected)));
    });
  }
});

test('fails when a live map is an HTML fallback or a topic map contains a profile', async (t) => {
  const { status, report } = await runAudit(t, (routes, origin) => {
    routes.set(profilesPath, body(spa));
    routes.set(
      topicsPath,
      body(sitemap([profilePath], origin), 'application/xml'),
    );
  });
  assert.equal(status, 1);
  assert(
    report.problems.some(
      (item) => item.includes(profilesPath) && item.includes('expected XML'),
    ),
  );
  assert(
    report.problems.some(
      (item) =>
        item.includes(topicsPath) && item.includes('unexpected page path'),
    ),
  );
});

test('rejects off-origin entries and does not follow redirects', async (t) => {
  const deniedCalls = [];
  const denied = createServer((request, response) => {
    deniedCalls.push(request.url);
    response.end('Must not receive requests');
  });
  await new Promise((resolve) => denied.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => denied.close(resolve)));
  const offOrigin = `http://127.0.0.1:${denied.address().port}`;
  const { status, report, calls } = await runAudit(t, (routes) => {
    routes.set(
      profilesPath,
      body(sitemap([profilePath], offOrigin), 'application/xml'),
    );
    routes.set(topicPath, {
      status: 302,
      headers: { location: offOrigin + topicPath },
    });
  });
  assert.equal(status, 1);
  assert(
    report.problems.some((item) =>
      item.includes('outside the configured origin'),
    ),
  );
  assert(
    report.problems.some(
      (item) => item.includes(topicPath) && item.includes('HTTP 302'),
    ),
  );
  assert(!calls.includes(profilePath));
  assert.deepEqual(deniedCalls, []);
});

test('does not silently accept redirects, non-HTML or HTTP failures for listed live URLs', async (t) => {
  const { status, report, calls } = await runAudit(t, (routes) => {
    routes.set(profilePath, {
      status: 302,
      headers: { location: '/unexpected-redirect/' },
    });
    routes.set(topicPath, body('{}', 'application/json'));
    routes.set(topicExtraPath, body(spa, 'text/html', 404));
  });
  assert.equal(status, 1);
  for (const path of [profilePath, topicPath, topicExtraPath]) {
    assert(report.problems.some((item) => item.includes(path)));
  }
  assert(!calls.includes('/unexpected-redirect/'));
});

test('uses bounded parallel requests for a larger sitemap', async (t) => {
  const paths = Array.from(
    { length: 17 },
    (_index, index) => `/teachers/sample-${index}/`,
  );
  const { status, report, maxInFlight } = await runAudit(
    t,
    (routes, origin) => {
      routes.set(profilesPath, body(sitemap(paths, origin), 'application/xml'));
      for (const path of paths) routes.set(path, body(spa));
    },
  );
  assert.equal(status, 0);
  assert.equal(report.dynamic.length, paths.length + 2);
  assert(maxInFlight > 1 && maxInFlight <= 6, `max in flight = ${maxInFlight}`);
});
