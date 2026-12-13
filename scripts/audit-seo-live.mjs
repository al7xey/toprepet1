import { parse } from 'parse5';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const requireLive = args.includes('--require-live');
const positional = args.filter((arg) => arg !== '--require-live');
const manifestOption = positional.indexOf('--legacy-profiles');
const manifestPath =
  manifestOption < 0 ? undefined : positional.splice(manifestOption, 2)[1];
if (
  positional.length > 1 ||
  positional.some((arg) => arg.startsWith('--')) ||
  (manifestOption >= 0 &&
    (!manifestPath || manifestPath.startsWith('--') || positional.length !== 1))
)
  throw new Error(
    'Usage: node scripts/audit-seo-live.mjs [origin] [--require-live] [--legacy-profiles <manifest.json> (explicit origin required)]',
  );
const [frontend = 'https://toprepet.ru'] = positional;
const configured = new URL(frontend);
if (
  !['http:', 'https:'].includes(configured.protocol) ||
  configured.username ||
  configured.password ||
  configured.pathname !== '/' ||
  configured.search ||
  configured.hash
) {
  throw new Error('Provide a bare HTTP(S) frontend origin');
}
const origin = configured.origin;
const expectedMaps = new Map([
  ['/sitemap-static.xml', 'static'],
  ['/sitemap-live/profiles.xml', 'profiles'],
  ['/sitemap-live/topics.xml', 'topics'],
]);
const livePaths = {
  profiles: /^\/teachers\/[\w-]+\/$/,
  topics: /^\/learn\/[\w-]+\/[\w-]+\/$/,
};

const sitemapMime = /^(?:application|text)\/xml(?:\s*;|$)/i;
const htmlMime = /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i;
const maxEntries = 50_000;
const concurrency = 6;
const problems = [];
const sitemaps = [];

async function loadLegacyProfiles(file) {
  let entries;
  try {
    entries = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    throw new Error('Legacy profile manifest must be a readable JSON file');
  }
  if (!Array.isArray(entries) || !entries.length || entries.length > 1000) {
    throw new Error('Legacy profile manifest must contain 1–1000 entries');
  }
  const seen = new Set();
  for (const [index, entry] of entries.entries()) {
    const fail = () => {
      throw new Error(`Invalid legacy profile manifest entry ${index + 1}`);
    };
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail();
    const { path, disposition, target } = entry;
    const isPath = (value) =>
      typeof value === 'string' &&
      livePaths.profiles.test(value) &&
      new URL(value, origin).pathname === value;
    if (
      !isPath(path) ||
      seen.has(path) ||
      !['retained', 'moved', 'retired'].includes(disposition) ||
      Object.keys(entry).some(
        (key) => !['path', 'disposition', 'target'].includes(key),
      ) ||
      (disposition === 'moved'
        ? !isPath(target) || target === path
        : target !== undefined)
    )
      fail();
    seen.add(path);
  }
  return entries;
}

// Validate the explicitly chosen expectation list before making any requests.
const legacyEntries = manifestPath
  ? await loadLegacyProfiles(manifestPath)
  : [];

async function get(path, readBody = true) {
  const url = new URL(path, origin);
  if (url.origin !== origin || url.username || url.password) {
    throw new Error('Outside the configured origin');
  }
  try {
    // A redirect is evidence the listed URL is not directly reachable;
    // never turn a sitemap URL or redirect into a fetch on another origin.
    const response = await fetch(url, {
      signal: AbortSignal.timeout(30_000),
      redirect: 'manual',
    });
    let html = '';
    if (readBody) html = await response.text();
    else await response.body?.cancel();
    return {
      status: response.status,
      url: response.url,
      headers: Object.fromEntries(response.headers),
      html,
    };
  } catch {
    problems.push(`${path}: network or response error`);
    return { status: null, url: url.href, headers: {}, html: '' };
  }
}

async function mapLimited(items, callback) {
  const result = Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        result[index] = await callback(items[index]);
      }
    }),
  );
  return result;
}

// Parse only the XML emitted by our static generator and Django, not
// arbitrary XML. Anchored elements, mandatory sitemap namespace, and
// complete consumption reject HTML, malformed XML, extensions, and DTDs.
function readSitemap(source) {
  const malformed = () => {
    throw new Error('malformed sitemap XML');
  };
  const doc = source
    .trim()
    .replace(
      /^<\?xml\s+version=(['"])1\.0\1(?:\s+encoding=(['"])utf-8\2)?\s*\?>\s*/i,
      '',
    );
  const open =
    /^<(sitemapindex|urlset)\s+xmlns=(['"])http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9\2\s*(\/?)>/.exec(
      doc,
    );
  if (!open) return malformed();
  const [, root, , selfClosing] = open;
  if (selfClosing) {
    if (open[0] !== doc) return malformed();
    return { root, locations: [] };
  }
  const closing = `</${root}>`;
  if (!doc.endsWith(closing)) return malformed();
  const body = doc.slice(open[0].length, -closing.length);
  const name = root === 'sitemapindex' ? 'sitemap' : 'url';
  const skipSpace = /\s*/y;
  const entry = new RegExp(
    `<${name}>\\s*<loc>\\s*([^<>]+?)\\s*</loc>\\s*(?:<lastmod>[\\dT:+.Z-]+</lastmod>\\s*)?</${name}>`,
    'y',
  );
  const locations = [];
  let cursor = 0;
  while (cursor < body.length) {
    skipSpace.lastIndex = cursor;
    skipSpace.exec(body);
    cursor = skipSpace.lastIndex;
    if (cursor === body.length) break;
    entry.lastIndex = cursor;
    const match = entry.exec(body);
    if (!match || locations.length >= maxEntries) return malformed();
    // Generated sitemap paths never need XML entities. Reject them rather
    // than misinterpret a URI, for example an escaped query separator.
    if (/[&\s]/u.test(match[1])) return malformed();
    locations.push(match[1]);
    cursor = entry.lastIndex;
  }
  return { root, locations };
}

function readPath(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalid sitemap URL');
  }
  if (url.origin !== origin || url.username || url.password) {
    throw new Error('sitemap URL is outside the configured origin');
  }
  if (
    /[?#]/.test(raw) ||
    raw !== url.href ||
    url.pathname.startsWith('//') ||
    /%2f|%5c/i.test(url.pathname)
  ) {
    throw new Error(
      'expected a canonical page path without a query or fragment',
    );
  }
  return url.pathname;
}

async function inspectMap(path, expectedRoot) {
  const response = await get(path);
  const summary = { path, status: response.status, type: null, entries: null };
  sitemaps.push(summary);
  if (response.status !== 200) {
    if (response.status !== null)
      problems.push(`${path}: HTTP ${response.status}`);
    return null;
  }
  if (!sitemapMime.test(response.headers['content-type'] ?? '')) {
    problems.push(`${path}: expected XML Content-Type`);
    return null;
  }
  try {
    const { root, locations } = readSitemap(response.html);
    if (expectedRoot && root !== expectedRoot) {
      throw new Error(`expected ${expectedRoot}, got ${root}`);
    }
    const paths = locations.map(readPath);
    if (new Set(paths).size !== paths.length)
      throw new Error('duplicate paths');
    Object.assign(summary, { type: root, entries: paths.length });
    return { root, paths };
  } catch (error) {
    problems.push(`${path}: ${error.message}`);
    return null;
  }
}

async function discoverPages() {
  const root = await inspectMap('/sitemap.xml');
  if (!root) return [];
  if (root.root === 'urlset') {
    return root.paths.map((path) => ({ path, kind: 'static' }));
  }
  for (const [path, kind] of expectedMaps) {
    if (!root.paths.includes(path))
      problems.push(`/sitemap.xml: missing ${kind} sitemap ${path}`);
  }
  for (const path of root.paths) {
    if (!expectedMaps.has(path))
      problems.push('/sitemap.xml: unexpected child path');
  }
  const pages = [];
  for (const [mapPath, kind] of expectedMaps) {
    if (!root.paths.includes(mapPath)) continue;
    const child = await inspectMap(mapPath, 'urlset');
    if (kind === 'static' && child?.paths.length === 0) {
      problems.push(`${mapPath}: static sitemap is empty`);
    }
    for (const path of child?.paths ?? []) {
      if (livePaths[kind] && !livePaths[kind].test(path)) {
        problems.push(`${mapPath}: unexpected page path ${path}`);
      } else {
        pages.push({ path, kind });
      }
    }
  }
  const unique = new Map();
  for (const page of pages) {
    if (unique.has(page.path))
      problems.push(`${page.path}: appears in multiple sitemaps`);
    else unique.set(page.path, page);
  }
  return [...unique.values()];
}

const walk = (node) => [node, ...(node.childNodes || []).flatMap(walk)];
const attr = (node, name) =>
  node.attrs?.find((item) => item.name === name)?.value;
const content = (node) =>
  node.nodeName === '#text'
    ? node.value
    : (node.childNodes || []).map(content).join(' ');
const visibleText = (node) =>
  ['script', 'style', 'template'].includes(node.tagName)
    ? ''
    : node.nodeName === '#text'
      ? node.value
      : (node.childNodes || []).map(visibleText).join(' ');

async function inspectStatic(path) {
  const page = await get(path);
  const nodes = walk(parse(page.html));
  const tag = (name) => nodes.filter((node) => node.tagName === name);
  const meta = (name) =>
    attr(
      tag('meta').find(
        (node) =>
          attr(node, 'name') === name || attr(node, 'property') === name,
      ) || {},
      'content',
    );
  const schemas = tag('script')
    .filter((node) => attr(node, 'type') === 'application/ld+json')
    .map((node) => {
      try {
        return JSON.parse(content(node));
      } catch {
        return { invalid: true };
      }
    });
  return {
    path,
    status: page.status,
    url: page.url,
    title: tag('title').map(content),
    description: meta('description'),
    canonical: tag('link')
      .filter((node) => attr(node, 'rel') === 'canonical')
      .map((node) => attr(node, 'href')),
    robots: meta('robots'),
    xRobots: page.headers['x-robots-tag'],
    h1: tag('h1').map(content),
    mainH1: walk(tag('main')[0] || {}).filter((node) => node.tagName === 'h1')
      .length,
    hiddenContent: page.html.includes('<!--$?-->'),
    ogImage: meta('og:image'),
    textLength: visibleText(tag('main')[0] || {}).trim().length,
    schemas,
    links: tag('a')
      .map((node) => attr(node, 'href'))
      .filter(Boolean),
    images: tag('img').map((node) => ({
      src: attr(node, 'src'),
      alt: attr(node, 'alt'),
    })),
  };
}

async function inspectDynamic({ path, kind }) {
  // A 200 on an SPA shell only proves that the URL is reachable.
  // Don't mislabel unhydrated HTML as the page or claim its SEO passes.
  const page = await get(path, false);
  if (page.status !== null && page.status !== 200) {
    problems.push(`${path}: HTTP ${page.status}`);
  } else if (
    page.status === 200 &&
    !htmlMime.test(page.headers['content-type'] ?? '')
  ) {
    problems.push(`${path}: expected HTML Content-Type`);
  }
  if (/noindex/i.test(page.headers['x-robots-tag'] ?? '')) {
    problems.push(`${path}: X-Robots-Tag noindex`);
  }
  return { path, kind, status: page.status, hydrationRequired: true };
}

function inspectProfileCanonical(path, page) {
  if (
    page.status !== 200 ||
    !htmlMime.test(page.headers['content-type'] ?? '')
  ) {
    return false;
  }
  const head = walk(parse(page.html)).find((node) => node.tagName === 'head');
  const canonicals = walk(head || {}).filter(
    (node) =>
      node.tagName === 'link' &&
      (attr(node, 'rel') ?? '')
        .toLowerCase()
        .split(/\s+/)
        .includes('canonical'),
  );
  return (
    canonicals.length === 1 &&
    attr(canonicals[0], 'href') === new URL(path, origin).href
  );
}

async function inspectLegacyProfile({ path, disposition, target }) {
  const original = await get(path, disposition === 'retained');
  const record = {
    path,
    disposition,
    status: original.status,
    hydrationRequired: true,
  };
  if (disposition === 'retired') {
    if (![404, 410].includes(original.status) && original.status !== null) {
      problems.push(
        `${path}: legacy retired profile expected HTTP 404 or 410, got ${original.status}`,
      );
    }
    return record;
  }

  let page = original;
  if (disposition === 'moved') {
    record.target = target;
    let location;
    try {
      if (original.headers.location) {
        location = new URL(original.headers.location, original.url).href;
      }
    } catch {
      /* Invalid Location never matches the expected target. */
    }
    if (original.status !== 301 || location !== new URL(target, origin).href) {
      if (original.status !== null) {
        problems.push(
          `${path}: legacy moved profile expected HTTP 301 directly to ${target}`,
        );
      }
      return record;
    }
    // Follow only the declared same-origin path, never a server-provided URL.
    page = await get(target);
    record.targetStatus = page.status;
  }

  record.selfCanonical = inspectProfileCanonical(target ?? path, page);
  if (page.status !== null && !record.selfCanonical) {
    problems.push(
      `${path}: legacy ${disposition} profile expected direct HTTP 200 HTML with exactly one self-canonical (got HTTP ${page.status})`,
    );
  }
  return record;
}

const entries = await discoverPages();
if (!entries.length) problems.push('No page URLs were discovered');
if (requireLive) {
  if (sitemaps[0]?.type !== 'sitemapindex') {
    problems.push('/sitemap.xml: live sitemap index required');
  }
  for (const { path, entries: count } of sitemaps) {
    if (path.startsWith('/sitemap-live/') && count === 0) {
      problems.push(`${path}: live sitemap is empty`);
    }
  }
}
const records = await mapLimited(
  entries.filter(({ kind }) => kind === 'static'),
  ({ path }) => inspectStatic(path),
);
const dynamic = await mapLimited(
  entries.filter(({ kind }) => kind !== 'static'),
  inspectDynamic,
);
const legacyProfiles = await mapLimited(legacyEntries, inspectLegacyProfile);
const probes = await mapLimited(
  [
    '/robots.txt',
    '/blog/admin/',
    '/teacher/english/',
    '/seo-audit-missing-page/',
  ],
  async (path) => {
    const page = await get(path);
    return {
      path,
      status: page.status,
      robots: page.html.match(/name="robots" content="([^"]+)"/)?.[1],
      redirect: page.html.match(/http-equiv="refresh" content="([^"]+)"/)?.[1],
    };
  },
);

for (const page of records) {
  problems.push(
    ...[
      page.status !== null &&
        page.status !== 200 &&
        `${page.path}: HTTP ${page.status}`,
      page.h1.length !== 1 && `${page.path}: ${page.h1.length} h1`,
      page.mainH1 !== 1 && `${page.path}: main heading`,
      page.hiddenContent && `${page.path}: hidden content`,
      page.canonical.length !== 1 &&
        `${page.path}: duplicate/missing canonical`,
      page.canonical[0] !== new URL(page.path, origin).href &&
        `${page.path}: canonical`,
      !page.description && `${page.path}: description`,
      /noindex/i.test(`${page.robots} ${page.xRobots}`) &&
        `${page.path}: noindex`,
      page.schemas.some((schema) => schema.invalid) &&
        `${page.path}: invalid JSON-LD`,
    ].filter(Boolean),
  );
}

const sitemapStatus = sitemaps[0]?.status;
problems.sort();
await mkdir('outputs', { recursive: true });
await writeFile(
  'outputs/seo-live-audit.json',
  JSON.stringify(
    {
      origin,
      requireLive,
      sitemapStatus,
      sitemaps,
      records,
      dynamic,
      legacyProfiles,
      probes,
      problems,
    },
    null,
    2,
  ),
);
console.table(
  records.map(({ path, status, title, textLength, h1 }) => ({
    path,
    status,
    title: title[0],
    textLength,
    h1: h1.length,
  })),
);
console.log(
  JSON.stringify(
    {
      pages: records.length + dynamic.length,
      staticHtml: records.length,
      liveHttpOnly: dynamic.length,
      legacyHttpOnly: legacyProfiles.length,
      requireLive,
      sitemapStatus,
      sitemaps,
      probes,
      problems,
    },
    null,
    2,
  ),
);
if (problems.length) process.exitCode = 1;
