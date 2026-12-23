import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const originalNow = Date.now;
try {
  const analytics = await server.ssrLoadModule('/src/features/analytics/index.ts');
  const consent = await server.ssrLoadModule('/src/shared/lib/cookie-consent.ts');
  const storage = new Map();
  const scripts = [];
  const removedCookies = [];
  const calls = [];
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.window = { dispatchEvent() {} };
  globalThis.location = new URL('https://toprepet.ru/');
  globalThis.document = {
    referrer: 'https://example.com/?email=private@example.com', title: 'TopRepet',
    head: { append: script => scripts.push(script) },
    createElement: () => ({ dataset: {}, remove() { this.removed = true; } }),
    querySelector: selector => selector === 'h1' ? { textContent: 'Топ репет' } : scripts.findLast(script => !script.removed) ?? null,
    get cookie() { return '_ym_uid=123; necessary=yes'; },
    set cookie(value) { removedCookies.push(value); },
  };
  assert.equal(analytics.syncAnalytics(), false, 'Fresh visitor is not tracked');
  analytics.trackPage();
  assert.equal(scripts.length, 0, 'No script before a choice');
  consent.saveCookieChoice('necessary');
  assert.equal(analytics.syncAnalytics(), false);
  assert.equal(window.ym, undefined, 'Refusal keeps analytics disabled');
  analytics.trackMessenger('telegram');
  assert.equal(scripts.length, 0, 'No script after refusal');
  assert.ok(removedCookies.every(cookie => cookie.startsWith('_ym_')));
  consent.saveCookieChoice('all');
  analytics.trackPage();
  analytics.trackPage();
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'https://mc.yandex.ru/metrika/tag.js?id=112922088');
  const pending = window.ym.a;
  assert.equal(pending.filter(call => call[1] === 'init').length, 1);
  assert.equal(pending.filter(call => call[1] === 'hit').length, 1, 'One hit per route');
  assert.equal(pending[0][2].defer, true);
  assert.equal(pending[0][2].webvisor, false);
  assert.equal(pending[1][3].referer, '');
  consent.saveCookieChoice('necessary');
  assert.equal(analytics.syncAnalytics(), false);
  assert.equal(pending.length, 0, 'Withdrawal cancels pending vendor events');
  assert.equal(scripts[0].removed, true);
  assert.equal(window.ym, undefined);
  consent.saveCookieChoice('all');
  analytics.trackPage();
  assert.equal(scripts.length, 2);
  window.ym = (...args) => calls.push(args); // Mock the loaded API; no network telemetry.
  globalThis.location = new URL('https://toprepet.ru/teachers/dmitry-volkov/');
  analytics.trackPage();
  analytics.trackMessenger('telegram');
  assert.ok(!calls.some(call => call[2] === 'teacher_profile_view'), 'URL alone must not count an unconfirmed profile');
  const viewed = { current: null };
  const teacher = { status: 'published' };
  const loaded = { loading: false, error: null, status: 200 };
  const recordView = (profile, request) => analytics.trackProfileViewOnce(analytics.confirmedProfileView(profile, request), viewed);
  const profileGoals = () => calls.filter(call => call[2] === 'teacher_profile_view');
  recordView(teacher, { ...loaded, loading: true });
  recordView(teacher, { ...loaded, status: 404 });
  recordView(teacher, { ...loaded, error: 'Unavailable' });
  recordView(undefined, loaded);
  recordView({ status: 'hidden' }, loaded);
  assert.equal(profileGoals().length, 0, 'No goal for stale, missing, loading or unpublished profiles');
  recordView(teacher, loaded);
  recordView(teacher, loaded);
  assert.equal(profileGoals().length, 1, 'The same confirmed profile is counted once');
  assert.deepEqual(profileGoals()[0][3], { page: 'teacher_profile' });
  assert.ok(calls.some(call => call[2] === 'contact_student_click'));
  assert.ok(calls.some(call => call[2] === 'contact_telegram'));
  assert.notEqual(calls.findLast(call => call[1] === 'hit')[3].title, document.title, 'Never read an arbitrary browser title for analytics');
  const pages = JSON.parse(await readFile('frontend/src/shared/config/seo-pages.json', 'utf8'));
  for (const [path, page] of Object.entries({ ...pages, '/blog': { title: 'Блог TopRepet' } })) {
    globalThis.location = new URL(`https://toprepet.ru${path === '/' ? '/' : `${path}/`}`);
    document.title = page.title;
    const before = calls.filter(call => call[1] === 'hit').length;
    analytics.trackPage();
    analytics.trackPage();
    const pageHits = calls.filter(call => call[1] === 'hit');
    assert.equal(pageHits.length, before + 1, `${path}: one public page view`);
    assert.equal(pageHits.at(-1)[2], location.href);
    assert.equal(pageHits.at(-1)[3].title, page.title);
    assert.equal(calls.filter(call => call[2] === 'teacher_profile_view').length, 1, 'SPA hits do not repeat the confirmed-profile goal');
  }
  globalThis.location = new URL('https://toprepet.ru/?utm_source=yandex&email=private@example.com');
  analytics.trackPage();
  assert.equal(calls.findLast(call => call[1] === 'hit')[2], 'https://toprepet.ru/?utm_source=yandex', 'Retain campaign attribution without personal query values');
  assert.equal(analytics.pageKind('/legal/payment-refund/'), 'legal');
  assert.equal(analytics.pageKind('/contact/'), 'contact');
  const hits = calls.filter(call => call[1] === 'hit').length;
  analytics.trackPage();
  assert.equal(calls.filter(call => call[1] === 'hit').length, hits);
  globalThis.location = new URL('https://toprepet.ru/blog/admin/');
  assert.equal(analytics.syncAnalytics(), false);
  assert.equal(calls.at(-1)[1], 'destruct');
  const count = calls.length;
  analytics.trackGoal('blog_article_view');
  assert.equal(calls.length, count, 'Admin events excluded');
  for (const path of ['/account/subscription/','/checkout/private-example/','/assistant/','/learn/math/student-example/','/unrecognized-private-address/','/me/lessons/', '/tutor/finance/', '/admin/disputes/', '/book/ekaterina-morozova/', '/onboarding/', '/auth/verify/', '/login', '/signup/', '/RESET-password/?token=do-not-track', '/verify-email/?token=do-not-track', '/%6cogin']) {
    globalThis.location = new URL('https://toprepet.ru' + path);
    const before = calls.length;
    assert.equal(analytics.syncAnalytics(), false, path);
    analytics.trackPage();
    analytics.trackGoal('blog_article_view');
    assert.equal(calls.length, before, `${path}: no views, goals or vendor startup`);
  }
  for (const [i, privatePath] of ['/reset-password/', '/verify-email/', '/auth/verify/'].entries()) {
    // Restart at a fresh public page as on a full browser navigation from the private auth screen.
    globalThis.location = new URL('https://toprepet.ru' + privatePath);
    analytics.syncAnalytics();
    document.referrer = location.href + '?token=do-not-track';
    globalThis.location = new URL(`https://toprepet.ru/teachers/ekaterina-morozova/?utm_source=verification-test-${i}`);
    const before = calls.length;
    analytics.trackPage();
    assert.equal(calls.slice(before).find(call => call[1] === 'init')[2].referrer, '', privatePath + ': private referrer excluded from init');
    assert.equal(calls.slice(before).find(call => call[1] === 'hit')[3].referer, '', privatePath + ': private referrer excluded from hit');
  }
  analytics.trackGoal('book_start', { kind: 'intro' });
  assert.ok(calls.some(call => call[2] === 'book_start' && call[3].kind === 'intro' && call[3].page === 'teacher_profile'));
  globalThis.location = new URL('https://toprepet.ru/teachers/private-example/?utm_campaign=Child%20Private%20Text&utm_source=private-example&gclid=123456789');
  document.title='Child Private Text';document.referrer='https://private-example.invalid/child/photo.jpg';
  const offset=calls.length;analytics.trackPage();analytics.trackGoal('teacher_search',{has_query:true,email:'child@example.invalid',photo:'/child/photo.jpg',text:'Child Private Text'});
  const sent=JSON.stringify(calls.slice(offset));
  assert.ok(sent.includes('/teachers/profile/')&&sent.includes('has_query'));
  for(const secret of ['private-example','Child Private Text','photo.jpg','child@example','123456789','utm_campaign','gclid'])assert.ok(!sent.includes(secret),secret);
  assert.equal(analytics.pageKind('/requests/'), 'requests');
  assert.equal(analytics.pageKind('/help/'), 'help');
  globalThis.location = new URL('http://127.0.0.1:5173/');
  assert.equal(analytics.syncAnalytics(), false, 'Local development excluded');
  globalThis.location = new URL('https://toprepet.ru/for-repetitor/');
  analytics.trackPage();
  analytics.trackMessenger('vk');
  assert.ok(calls.some(call => call[2] === 'contact_tutor_click'));
  consent.saveCookieChoice('necessary');
  analytics.syncAnalytics();
  const stopped = calls.length;
  analytics.trackGoal('section_view');
  assert.equal(calls.length, stopped, 'No events after withdrawal');
  assert.equal(analytics.safeChoice('alex@example.com'), 'other');
  assert.equal(analytics.safeChoice('Информатика'), 'Информатика');
  assert.equal(analytics.analyticsUrl('https://toprepet.ru/?utm_source=yandex&email=private@example.com&phone=79991234567#private'), 'https://toprepet.ru/?utm_source=yandex');
  consent.saveCookieChoice('all');
  const saved = originalNow();
  Date.now = () => saved + 181 * 24 * 60 * 60 * 1000;
  assert.equal(consent.cookieChoice(), null, 'Stored/session permission expires');
  Date.now = originalNow;
  globalThis.localStorage = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  consent.saveCookieChoice('all');
  assert.equal(consent.cookieChoice(), 'all');
  Date.now = () => originalNow() + 181 * 24 * 60 * 60 * 1000;
  assert.equal(consent.cookieChoice(), null, 'Volatile permission expires');
  const app = await readFile('frontend/src/app/app.tsx', 'utf8');
  assert.ok(app.includes('<MetrikaTracker />'));
  assert.ok(app.includes('<AnalyticsChoice />'), 'First visit has explicit choice');
  console.log('Metrika verified: explicit consent, SPA hits, goals, privacy, withdrawal, exclusions and expiry.');
} finally {
  Date.now = originalNow;
  for (const key of ['window', 'location', 'document', 'localStorage']) delete globalThis[key];
  await server.close();
}
