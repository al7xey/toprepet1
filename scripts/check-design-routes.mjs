import { chromium, webkit } from '@playwright/test';
import { designRouteCoverage } from './design-route-coverage.mjs';
import { mkdir, writeFile } from 'node:fs/promises';

const base = new URL(process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4520/');
if (!['127.0.0.1','localhost','[::1]'].includes(base.hostname)) throw new Error('Только локальная демоверсия.');
const all = await designRouteCoverage();
const width = Number(process.env.WIDTH ?? 390);
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chromium';
if (![320, 390, 768, 1440].includes(width)) throw new Error('WIDTH: 320, 390, 768 или 1440');
const aliases = { '/verify-email': '/login', '/lessons': '/teachers', '/contact': '/help', '/free-intro': '/teachers', '/direction/:id': '/teachers', '/for-tutors': '/for-repetitor', '/teacher/:id': '/teachers/ekaterina-morozova', '/tutor/requests/:id': '/tutor/requests', '/me/payments': '/me/lessons', '/admin': '/admin/disputes' };
const normalized = pathname => pathname.replace(/\/$/, '') || '/';
const height = width < 360 ? 568 : width < 500 ? 844 : 900;
const credentials = { student: 'olga@mail.ru', tutor: 'ekaterina@toprepet.ru', admin: 'admin@toprepet.ru' };
const browser = await (engine === 'webkit' ? webkit : chromium).launch();
const outcomes = [];
try {
 for (const role of ['guest','student','tutor','admin']) {
  const context = await browser.newContext({ viewport:{width,height}, reducedMotion:'reduce', hasTouch:width<500, isMobile:width<500 });
  await context.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  const page=await context.newPage();
  if (role !== 'guest') {
    await page.goto(new URL('/login', base).href,{waitUntil:'domcontentloaded'});
    await page.locator('input[type=email]').fill(credentials[role],{timeout:12000});
    await page.locator('input[type=password]').fill('demo');
    await page.locator('main form button[type=submit]').click();
    await page.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:12000});
  }
  for (const {template,example,limitation} of all.filter(entry=>entry.role===role)) {
    const row={role,template,example,limitation};
    try {
      await page.goto(new URL(example,base).href,{waitUntil:'domcontentloaded',timeout:12000});
      const cms = template.startsWith('/blog/admin');
      const thread = /^\/(me|tutor)\/chats\/(new|:id)$/.test(template);
      const selector = cms ? '.blog-root' : thread ? '.tg-main' : 'main:not(.trk-session-state)';
      if (thread) await page.getByRole('textbox', { name: 'Сообщение' }).waitFor({ state: 'visible', timeout: 9000 });
      await page.waitForFunction(({ selector }) => {
        const pane = [...document.querySelectorAll(selector)].find(el => el.innerText.trim() && el.getClientRects().length);
        return pane && !/^Открываем (?:страницу|диалог)/.test(pane.innerText.trim());
      }, { selector }, { timeout: 9000 });
      Object.assign(row, await page.evaluate((selector) => {
        const pane = [...document.querySelectorAll(selector)].find(el => el.innerText.trim() && el.getClientRects().length);
        return { opened: location.pathname, title: (pane?.querySelector('h1,h2')?.textContent ?? pane?.innerText ?? '').trim().slice(0, 90), overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      }, selector));
      const expected = cms ? '/blog/admin/login' : aliases[template] ?? new URL(example, base).pathname;
      if (!row.title || row.overflow) row.problem = !row.title ? 'Экран без видимого результата' : 'Горизонтальное переполнение документа';
      else if (template === '/me/chats/new' ? !/^\/me\/chats\/[^/]+$/.test(row.opened) || row.opened === '/me/chats/new' : normalized(row.opened) !== normalized(expected)) row.problem = `Неожиданный переход: ${row.opened}`;
    } catch (e) { row.problem=String(e).split('\n')[0]; }
    outcomes.push(row);
  }
  await context.close();
 }
} finally { await browser.close(); }
const output = new URL('../work/design-500/', import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(new URL(`./sweep-${engine}-${width}.json`, output), JSON.stringify(outcomes,null,2));
process.exitCode = Number(outcomes.some(row => row.problem));
console.log(JSON.stringify({engine,width,routeTemplates:outcomes.length,limits:outcomes.filter(x=>x.limitation).length,problems:outcomes.filter(x=>x.problem).map(x=>[x.template,x.problem])}));
