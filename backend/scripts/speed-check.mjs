import { chromium } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const web = 'http://127.0.0.1:4417';
const localApi = 'http://127.0.0.1:8417';
const paths = ['/', '/teachers/', '/teachers/ekaterina-morozova/', '/learn/math/percent/'];
const network = { offline: false, latency: 100, downloadThroughput: 625000, uploadThroughput: 125000 };
const metrics = ['lcp', 'cls', 'js', 'css'];
const median = values => values.sort((a, b) => a - b)[1];
const baseline = await readFile('docs/performance-baseline.json', 'utf8').then(JSON.parse, error => {
  if (error.code !== 'ENOENT') throw error;
  return {};
});
const browser = await chromium.launch();
const result = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  chromium: browser.version(), network, pages: {} };
try {
  for (const path of paths) {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.setCacheDisabled', { cacheDisabled: true });
      await session.send('Network.emulateNetworkConditions', network);
      await page.route('**/*', route => [web, localApi].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
      await page.addInitScript(() => {
        window.result = { lcp: 0, cls: 0 };
        let start = 0, last = 0, total = 0;
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) window.result.lcp = entry.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            if (entry.hadRecentInput) continue;
            if (entry.startTime - last >= 1000 || entry.startTime - start >= 5000) {
              total = 0;
              start = entry.startTime;
            }
            last = entry.startTime;
            total += entry.value;
            window.result.cls = Math.max(total, window.result.cls);
          }
        }).observe({ type: 'layout-shift', buffered: true });
      });
      const response = await page.goto(web + path);
      assert(response.ok());
      const content = path === '/' ? 'Найти репетитора' : path === '/teachers/' ? 'Анна Соколова'
        : path.startsWith('/learn/') ? 'Проценты от числа' : 'Екатерина Морозова';
      await page.getByText(content, { exact: false }).first().waitFor({ state: 'visible', timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      const sample = await page.evaluate(() => {
        const size = suffix => performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname.endsWith(suffix))
          .reduce((n, e) => n + e.encodedBodySize, 0);
        return { ...window.result, js: size('.js'), css: size('.css') };
      });
      assert(sample.lcp && sample.js && sample.css, 'Incomplete metrics for ' + path);
      samples.push(sample);
      await context.close();
    }
    const p50 = Object.fromEntries(metrics.map(key => [key, median(samples.map(sample => sample[key]))]));
    const prev = baseline.pages?.[path]?.p50;
    const worse = prev ? metrics.filter(k => p50[k] > prev[k] && p50[k] >= prev[k] * 1.2) : [];
    result.pages[path] = { p50, withinProposedBudget: p50.lcp <= 2500 && p50.cls <= .1, worse, samples };
    console.log(path, JSON.stringify(result.pages[path]));
  }
  await mkdir('work', { recursive: true });
  await writeFile('work/performance.json', JSON.stringify(result, null, 2) + '\n');
} finally {
  await browser.close();
}
