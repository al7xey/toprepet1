import { chromium, webkit } from '@playwright/test';
import { designRouteCoverage } from './design-route-coverage.mjs';
import { mkdir, writeFile } from 'node:fs/promises';

const base = new URL(process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4520/');
if (!['127.0.0.1','localhost','[::1]'].includes(base.hostname)) throw new Error('Только локальная демоверсия.');
const all = await designRouteCoverage();
const width = Number(process.env.WIDTH ?? 390);
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chromium';
if (![320, 390, 768, 1024, 1440].includes(width)) throw new Error('WIDTH: 320, 390, 768, 1024 или 1440');
const aliases = { '/verify-email': '/login', '/lessons': '/teachers', '/contact': '/help', '/free-intro': '/teachers', '/direction/:id': '/teachers', '/for-tutors': '/for-repetitor', '/teacher/:id': '/teachers/ekaterina-morozova', '/tutor/requests/:id': '/tutor/requests', '/me/payments': '/me/lessons', '/admin': '/admin/disputes' };
const normalized = pathname => pathname.replace(/\/$/, '') || '/';
const readyTimeout = 25_000; // Wait for the settled application even when CI is also building.
const height = Number(process.env.HEIGHT ?? (width < 360 ? 568 : width < 500 ? 844 : 900));
if (!Number.isInteger(height) || height < 300 || height > 3000) throw new Error('HEIGHT: целое число от 300 до 3000');
const roleFilter = process.env.AUDIT_ROLE;
if (roleFilter && !['guest','student','tutor','admin'].includes(roleFilter)) throw new Error('AUDIT_ROLE: guest, student, tutor или admin');
const credentials = { student: 'olga@mail.ru', tutor: 'ekaterina@toprepet.ru', admin: 'admin@toprepet.ru' };
const browser = await (engine === 'webkit' ? webkit : chromium).launch({
  executablePath: process.env.AUDIT_BROWSER_EXECUTABLE || undefined,
});
const outcomes = [];
try {
 for (const role of (roleFilter ? [roleFilter] : ['guest','student','tutor','admin'])) {
  const context = await browser.newContext({ viewport:{width,height}, reducedMotion:'reduce', hasTouch:width<500, isMobile:width<500 });
  await context.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  const page=await context.newPage();
  if (role !== 'guest') {
    await page.goto(new URL('/login', base).href,{waitUntil:'domcontentloaded'});
    await page.locator('input[type=email]').fill(credentials[role],{timeout:readyTimeout});
    await page.locator('input[type=password]').fill('demo');
    await page.locator('main form button[type=submit]').click();
    await page.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:readyTimeout});
  }
  for (const {template,example,limitation} of all.filter(entry=>entry.role===role)) {
    const row={role,template,example,limitation};
    try {
      await page.goto(new URL(example,base).href,{waitUntil:'domcontentloaded',timeout:readyTimeout});
      const cmsFallback = template === '/blog/admin/*';
      const cms = template.startsWith('/blog/admin') && !cmsFallback;
      const thread = /^\/(me|tutor)\/chats\/(new|:id|assistant)$/.test(template);
      const selector = cms ? '.blog-root' : thread ? '.tg-main' : 'main:not(.trk-session-state)';
      const expected = cms ? '/blog/admin/login' : aliases[template] ?? new URL(example, base).pathname;
      const isThread = (url) => /^\/me\/chats\/[^/]+$/.test(url.pathname) && url.pathname !== '/me/chats/new';
      // CMS renders a shell before its guard redirects. Wait for the settled URL,
      // not for whichever intermediate screen happens to have text first.
      await page.waitForURL(template === '/me/chats/new' ? isThread : url => normalized(url.pathname) === normalized(expected), { timeout: readyTimeout });
      // An unknown CMS path has its own 404; only registered private screens redirect.
      if (cmsFallback) {
        const main = page.getByRole('main');
        await main.getByRole('heading', { name: 'Страница не найдена', exact: true }).waitFor({ timeout: readyTimeout });
        const home = main.getByRole('link', { name: 'На главную', exact: true });
        await home.waitFor({ timeout: readyTimeout });
        const href = await home.getAttribute('href');
        if (!href || new URL(href, base).href !== new URL('/', base).href)
          throw new Error('В CMS 404 ссылка не возвращает на главную');
      }
      if (thread) await page.getByRole('textbox', { name: template.endsWith('/assistant') ? 'Сообщение ИИ-помощнику' : 'Сообщение' }).waitFor({ state: 'visible', timeout: readyTimeout });
      await page.waitForFunction(({ selector }) => {
        const pane = [...document.querySelectorAll(selector)].find(el => el.innerText.trim() && el.getClientRects().length);
        return pane && !/^Открываем (?:страницу|диалог)/.test(pane.innerText.trim());
      }, { selector }, { timeout: readyTimeout });
      Object.assign(row, await page.evaluate((selector) => {
        const pane = [...document.querySelectorAll(selector)].find(el => el.innerText.trim() && el.getClientRects().length);
        return { opened: location.pathname, title: (pane?.querySelector('h1,h2')?.textContent ?? pane?.innerText ?? '').trim().slice(0, 90), overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      }, selector));
      if (!row.title || row.overflow) row.problem = !row.title ? 'Экран без видимого результата' : 'Горизонтальное переполнение документа';
      else if (template === '/me/chats/new' ? !/^\/me\/chats\/[^/]+$/.test(row.opened) || row.opened === '/me/chats/new' : normalized(row.opened) !== normalized(expected)) row.problem = `Неожиданный переход: ${row.opened}`;
    } catch (e) {
      row.opened = new URL(page.url()).pathname;
      row.problem = String(e).split('\n')[0];
      row.visibleState = (await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')).trim().slice(0, 180);
    }
    outcomes.push(row);
  }
  await context.close();
 }
} finally { await browser.close(); }
const output = new URL('../work/design-500/', import.meta.url);
await mkdir(output, { recursive: true });
const suffix = process.env.HEIGHT || roleFilter ? `-${height}${roleFilter ? `-${roleFilter}` : ''}` : '';
await writeFile(new URL(`./sweep-${engine}-${width}${suffix}.json`, output), JSON.stringify(outcomes,null,2));
process.exitCode = Number(outcomes.some(row => row.problem));
console.log(JSON.stringify({engine,width,height,routeTemplates:outcomes.length,limits:outcomes.filter(x=>x.limitation).length,problems:outcomes.filter(x=>x.problem).map(x=>[x.template,x.problem])}));
