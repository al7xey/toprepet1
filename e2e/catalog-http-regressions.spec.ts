import { expect, test, type Page } from '@playwright/test';
import type { Tutor } from '../src/new-design/api/types';

const apiOrigin = process.env.E2E_API_URL;
const tutors: Tutor[] = Array.from({ length: 16 }, (_, index) => ({
  id: 't-http-' + (index + 1),
  name: 'Проверочный преподаватель ' + (index + 1),
  photo: '',
  headline: 'Физика и ЕГЭ',
  subjects: ['Физика'],
  cardSubjects: 'Физика',
  helpTopics: ['Физика'],
  experience: '5 лет',
  intro: 'Пример проверяемого профиля',
  approach: 'Примеры',
  achievements: [],
  price: 1400,
  studentPrice: 1400,
  introMinutes: 0,
  rating: null,
  reviewsCount: 0,
  status: 'published',
  timezone: 'Europe/Moscow',
}));

async function fakeBackend(page: Page) {
  const calls: string[] = [];
  let secondPageAttempts = 0;
  await page.route(
    (url) => url.origin === new URL(apiOrigin!).origin,
    async (route) => {
      const url = new URL(route.request().url());
      const headers = {
        'access-control-allow-origin':
          route.request().headers().origin ?? 'https://toprepet.ru',
        'access-control-allow-credentials': 'true',
      };
      const respond = (json: unknown, status = 200) =>
        route.fulfill({ json, status, headers });
      calls.push(url.pathname + url.search);
      if (url.pathname === '/tutors') {
        if (url.searchParams.get('cursor') === '8') {
          if (++secondPageAttempts === 1)
            return respond({ message: 'Временная ошибка проверки' }, 503);
          return respond({
            items: [tutors[7], ...tutors.slice(8)],
            total: 16,
            nextCursor: null,
          });
        }
        return respond({
          items: tutors.slice(0, 8),
          total: 16,
          nextCursor: '8',
        });
      }
      const tutor = tutors.find(
        (item) => url.pathname === '/tutors/' + item.id,
      );
      if (tutor) return respond(tutor);
      if (url.pathname === '/tutors/t-http-1/slots')
        return respond([
          { start: '2027-01-19T20:59:00Z', available: true },
          { start: '2027-01-19T21:00:00Z', available: true },
        ]);
      if (/^\/tutors\/.+\/(slots|reviews|materials)$/u.test(url.pathname))
        return respond([]);
      if (url.pathname === '/learn')
        return respond([
          {
            subject: 'Физика',
            subjectKey: 'phys',
            slug: 'ohm',
            title: 'Закон Ома',
          },
          {
            subject: 'Физика',
            subjectKey: 'phys',
            slug: 'power',
            title: 'Мощность',
          },
        ]);
      if (/^\/learn\/phys\/(ohm|power)$/u.test(url.pathname))
        return respond({
          subject: 'Физика',
          subjectKey: 'phys',
          slug: url.pathname.split('/').at(-1),
          title: url.pathname.endsWith('/ohm') ? 'Закон Ома' : 'Мощность',
          body: 'Синтетический разбор на стенде.',
          author: 'Тестовый автор',
          authorId: null,
          related: [],
          quiz: [],
        });
      return respond(
        { message: 'Недоступно' },
        url.pathname === '/auth/me' ? 401 : 404,
      );
    },
  );
  return calls;
}

test.describe('catalog regressions against the HTTP contract', () => {
  test.skip(
    !apiOrigin,
    'Requires frontend configured for HTTP; API responses intercepted',
  );

  test('TR-006 and TR-007: dynamic profile and midnight Moscow time from either region', async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'Explicit browser time zones cover this scenario',
    );
    for (const timezoneId of ['Europe/Moscow', 'Asia/Vladivostok']) {
      const context = await browser.newContext({ baseURL, timezoneId });
      const page = await context.newPage();
      await fakeBackend(page);
      const response = await page.goto('/teachers/t-http-1');
      expect(response?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: tutors[0].name }),
      ).toBeVisible();
      const calendar = page.locator('.trh-pf-calendar');
      await expect(calendar.getByRole('tab', { name: /19/ })).toBeVisible();
      await expect(
        calendar.getByRole('button', { name: '23:59' }),
      ).toBeVisible();
      await calendar.getByRole('tab', { name: /20/ }).click();
      await expect(
        calendar.getByRole('button', { name: '00:00' }),
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole('heading', { name: tutors[0].name }),
      ).toBeVisible();
      await page.goto('/teachers/t-hidden');
      await expect(
        page.getByRole('heading', { name: 'Анкета не найдена' }),
      ).toBeVisible();
      await expect(page.locator('meta[name=robots]')).toHaveAttribute(
        'content',
        'noindex,follow',
      );
      await context.close();
    }
  });

  test('TR-008: published topics get a canonical while a removed topic does not', async ({
    page,
  }) => {
    await fakeBackend(page);
    await page.goto('/learn');
    await expect(page).toHaveTitle(/Разборы заданий/);
    await page.getByRole('link', { name: 'Закон Ома' }).click();
    await expect(page).toHaveTitle('Закон Ома: разбор и тест — TopRepet');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      'https://toprepet.ru/learn/phys/ohm/',
    );
    await expect(page.locator('meta[name=description]')).toHaveAttribute(
      'content',
      'Физика. Синтетический разбор на стенде.',
    );
    await page.getByRole('link', { name: 'Все темы' }).click();
    await page.getByRole('link', { name: 'Мощность' }).click();
    await expect(page).toHaveTitle('Мощность: разбор и тест — TopRepet');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      'https://toprepet.ru/learn/phys/power/',
    );
    await page.goto('/learn/phys/removed');
    await expect(page).toHaveTitle('Разбор не найден — TopRepet');
    await expect(page.locator('link[rel=canonical]')).toHaveCount(0);
  });

  test('TR-019: cursor failure can be retried without losing first page or adding duplicates', async ({
    page,
  }) => {
    const calls = await fakeBackend(page);
    await page.goto('/teachers');
    const cards = page.locator('main a[data-tutor-id]');
    await expect(cards).toHaveCount(8);
    await cards.last().scrollIntoViewIfNeeded();
    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(cards).toHaveCount(16);
    const catalogCalls = calls.filter((path) => path.startsWith('/tutors?'));
    expect(
      catalogCalls.filter((path) => path.includes('cursor=8')),
    ).toHaveLength(2);
    // StrictMode can issue a superseded first request in Vite development mode.
    expect(
      catalogCalls
        .slice(catalogCalls.findIndex((path) => path.includes('cursor=8')))
        .every((path) => path.includes('cursor=8')),
    ).toBe(true);
    expect(
      new Set(
        await cards.evaluateAll((elements) =>
          elements.map((element) => (element as HTMLElement).dataset.tutorId),
        ),
      ).size,
    ).toBe(16);
  });

  test('TR-020: a new public profile fires a goal once, a 404 never fires it', async ({
    page,
    context,
    baseURL,
  }) => {
    await fakeBackend(page);
    await context.addInitScript(() => {
      localStorage.setItem(
        'toprepet-cookie-consent-v1',
        JSON.stringify({ version: 1, choice: 'all', at: Date.now() }),
      );
    });
    await page.route('https://toprepet.ru/**', async (route) => {
      const source = new URL(route.request().url());
      await route.fulfill({
        response: await route.fetch({
          url: new URL(source.pathname + source.search, baseURL).href,
        }),
      });
    });
    // Do not load script or send any analytics requests to the actual service.
    await page.route('https://mc.yandex.ru/**', (route) => route.abort());
    const goals = () =>
      page.evaluate(
        () =>
          (window as Window & { ym?: { a?: unknown[][] } }).ym?.a?.filter(
            (call) =>
              call[1] === 'reachGoal' && call[2] === 'teacher_profile_view',
          ) ?? [],
      );
    await page.goto('https://toprepet.ru/teachers/t-http-1');
    await expect(
      page.getByRole('heading', { name: tutors[0].name }),
    ).toBeVisible();
    await expect
      .poll(goals)
      .toEqual([
        [
          112922088,
          'reachGoal',
          'teacher_profile_view',
          { page: 'teacher_profile' },
        ],
      ]);
    await page.goto('https://toprepet.ru/teachers/t-hidden');
    await expect(
      page.getByRole('heading', { name: 'Анкета не найдена' }),
    ).toBeVisible();
    expect(await goals()).toEqual([]);
  });
});
