import { expect, test, type Page } from '@playwright/test';
import type { Lesson, Tutor, User } from '../frontend/src/new-design/api/types';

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

const secondSlot = '2027-01-19T21:00:00Z';
const student: User = {
  id: 's-clock-1',
  role: 'student',
  name: 'Проверочный ученик',
  email: 'clock@example.invalid',
  emailVerified: true,
  timezone: 'Asia/Vladivostok',
  onboarded: true,
};
const lesson: Lesson = {
  id: 'l-clock-1',
  kind: 'regular',
  tutorId: tutors[0].id,
  tutorName: tutors[0].name,
  tutorPhoto: '',
  studentId: student.id,
  studentName: student.name,
  subject: 'Физика',
  start: secondSlot,
  durationMin: 60,
  status: 'pending',
  price: 1400,
  tutorPrice: 1400,
  payment: 'none',
};

async function fakeBackend(page: Page, booking = false, accountTimezone = student.timezone) {
  const calls: string[] = [];
  let secondPageAttempts = 0;
  await page.route(
    (url) => url.origin === new URL(apiOrigin!).origin,
    async (route) => {
      const url = new URL(route.request().url());
      const headers = {
        'access-control-allow-origin':
          route.request().headers().origin ?? 'null',
        'access-control-allow-credentials': 'true',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'Content-Type, Idempotency-Key',
      };
      const respond = (json: unknown, status = 200) =>
        route.fulfill({ json, status, headers });
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers });
      calls.push(url.pathname + url.search);
      if (booking) {
        if (url.pathname === '/auth/me') return respond({ ...student, timezone: accountTimezone });
        if (url.pathname === '/bookings') return respond(lesson, 201);
        if (url.pathname === '/lessons/' + lesson.id) return respond(lesson);
        if (
          ['/me/lessons', '/me/notifications', '/conversations'].includes(
            url.pathname,
          )
        )
          return respond([]);
      }
      if (url.pathname === '/tutors') {
        if (url.searchParams.get('subject') === 'Химия')
          return respond({ items: [], total: 0, nextCursor: null });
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
          { start: secondSlot, available: true },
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
      if (
        ['/learn/chem/fixture', '/learn/unknown/fixture'].includes(url.pathname)
      )
        return respond({
          subject: url.pathname.includes('/chem/')
            ? 'Химия'
            : 'Тестовый предмет вне справочника',
          subjectKey: url.pathname.includes('/chem/') ? 'chem' : 'unknown',
          slug: 'fixture',
          title: 'Проверочный разбор',
          body: 'Синтетический разбор на стенде.',
          author: 'Тестовый автор',
          authorId: null,
          related: [],
          quiz: [],
        });
      if (/^\/learn\/phys\/(ohm|power)$/u.test(url.pathname))
        return respond({
          subject: 'Физика',
          subjectKey: 'phys',
          slug: url.pathname.split('/').at(-1),
          title: url.pathname.endsWith('/ohm') ? 'Закон Ома' : 'Мощность',
          body: 'Синтетический разбор на стенде.',
          author: 'Тестовый автор',
          authorId: tutors[0].id,
          related: [{ id: tutors[1].id, name: tutors[1].name }],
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
      const toggle = page.getByRole('button', { name: 'Расписание', exact: true });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      const calendar = page.getByRole('region', { name: 'Расписание занятий' });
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

  test('TR-007: the Moscow day and time survive booking and confirmation', async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'Explicit browser time zones cover this scenario',
    );
    for (const timezoneId of ['Europe/Moscow', 'Asia/Vladivostok']) {
      for (const accountTimezone of ['Europe/Moscow', 'Asia/Vladivostok']) {
        const context = await browser.newContext({ baseURL, timezoneId });
        const page = await context.newPage();
        try {
          await page.clock.setFixedTime(new Date('2027-01-18T00:00:00Z'));
          await fakeBackend(page, true, accountTimezone);
          await page.goto('/teachers/t-http-1');
          const toggle = page.getByRole('button', { name: 'Расписание', exact: true });
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
          await toggle.click();
          const calendar = page.getByRole('region', { name: 'Расписание занятий' });
          await calendar.getByRole('tab', { name: /20/ }).click();
          await calendar.getByRole('button', { name: '00:00' }).click();
          await page
            .getByRole('link', { name: 'Записаться на урок', exact: true })
            .click();
          await expect(
            page.getByRole('heading', { name: 'Запись на урок' }),
          ).toBeVisible();
          const expected = 'Ср 20 янв, 00:00';
          const summary = page
            .locator('.trk-summary .rowline')
            .filter({ hasText: 'Когда (МСК)' });
          await expect(summary).toContainText(expected);
          await page.locator('label.trk-check > i').click();
          const submitted = page.waitForRequest(
            (req) =>
              req.method() === 'POST' &&
              new URL(req.url()).pathname === '/bookings',
          );
          await page
            .getByRole('button', { name: 'Записаться', exact: true })
            .click();
          const input = (await submitted).postDataJSON();
          expect(input.start).toBe(secondSlot);
          await expect(
            page.getByRole('heading', { name: 'Ждём подтверждения', level: 1 }),
          ).toBeVisible();
          const result = page.locator('.p-book-outcome-when');
          const resultTime = result.locator(':scope > time');
          await expect(resultTime).toHaveText(expected);
          await expect(resultTime).toHaveAttribute('datetime', secondSlot);
          await expect(result).toContainText('МСК');

          // Browser timezone never controls the supplementary account clock.
          // On 20 January, Vladivostok is seven hours ahead of Moscow.
          const assertLocalTime = async (container: ReturnType<Page['locator']>) => {
            const local = container.locator('.student-local-time');
            if (accountTimezone === 'Europe/Moscow') {
              await expect(local).toHaveCount(0);
              await expect(container.locator('time')).toHaveCount(1);
            } else {
              await expect(local).toContainText('В вашем часовом поясе:');
              await expect(local.locator('time')).toHaveText(/20 янв\.? 2027 г\.?[,]? 07:00/);
              await expect(local.locator('time')).toHaveAttribute('datetime', secondSlot);
              await expect(container.locator('time')).toHaveCount(2);
            }
          };
          await assertLocalTime(result);
          await page.getByRole('link', { name: 'Открыть запись' }).click();
          const header = page.locator('.trk-lesson-heading');
          const lessonTime = header.locator('[data-lesson-start]');
          await expect(lessonTime).toHaveText(expected + ' МСК');
          await expect(lessonTime).toHaveAttribute('datetime', secondSlot);
          await assertLocalTime(header);
        } finally {
          await context.close();
        }
      }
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
    const publishedPower = page.getByRole('link', { name: 'Мощность', exact: true });
    await expect(publishedPower).toHaveAttribute('href', '/learn/phys/power');
    await publishedPower.click();
    await expect(page).toHaveTitle('Мощность: разбор и тест — TopRepet');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      'https://toprepet.ru/learn/phys/power/',
    );
    await page.goto('/learn/phys/removed');
    await expect(page).toHaveTitle('Разбор не найден — TopRepet');
    await expect(page.locator('link[rel=canonical]')).toHaveCount(0);
  });

  test('разбор сохраняет ссылку на автора и ведёт в каталог только по предмету', async ({
    page,
  }) => {
    const calls = await fakeBackend(page);
    await page.goto('/learn/phys/ohm/');
    await expect(
      page.getByRole('link', { name: 'К автору разбора' }),
    ).toHaveAttribute(
      'href',
      '/teachers/' +
        tutors[0].id +
        '?' +
        new URLSearchParams({ subject: 'Физика' }).toString(),
    );
    await expect(page.getByRole('link', { name: tutors[1].name })).toHaveCount(
      0,
    );
    await page.getByRole('link', { name: 'Репетиторы: Физика' }).click();
    await expect(
      page.getByRole('button', { name: 'Убрать фильтр: Физика' }),
    ).toBeVisible();
    expect([...new URL(page.url()).searchParams]).toEqual([
      ['subject', 'Физика'],
    ]);
    await expect
      .poll(() =>
        calls.some((call) => {
          const url = new URL(call, apiOrigin);
          return (
            url.pathname === '/tutors' &&
            url.searchParams.get('subject') === 'Физика' &&
            !url.searchParams.has('query') &&
            !url.searchParams.has('topic')
          );
        }),
      )
      .toBe(true);
  });

  test('разбор с неизвестным предметом не подменяет подбор свободным поиском', async ({
    page,
  }) => {
    await fakeBackend(page);
    await page.goto('/learn/unknown/fixture/');
    await expect(
      page.getByRole('heading', { name: 'Проверочный разбор' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /^Репетиторы:/ })).toHaveCount(
      0,
    );
  });

  test('пустой предмет из разбора не подменяется другими репетиторами', async ({
    page,
  }) => {
    await fakeBackend(page);
    await page.goto('/learn/chem/fixture/');
    await page.getByRole('link', { name: 'Репетиторы: Химия' }).click();
    await expect(
      page.getByText('Репетиторы не найдены', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('main a[data-tutor-id]')).toHaveCount(0);
    expect([...new URL(page.url()).searchParams]).toEqual([
      ['subject', 'Химия'],
    ]);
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

  test('TR-020: synthetic profile and 404 do not start analytics outside production', async ({
    page,
    context,
    baseURL,
  }) => {
    const local = new URL(baseURL!);
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(local.hostname);
    const externalRequests: string[] = [];
    // The test only loads loopback pages. fakeBackend below intercepts the API in-memory.
    await page.route('**/*', async (route) => {
      if (new URL(route.request().url()).origin === local.origin) return route.continue();
      externalRequests.push(route.request().url());
      await route.abort();
    });
    const calls = await fakeBackend(page);
    await context.addInitScript(() => {
      localStorage.setItem(
        'toprepet-cookie-consent-v1',
        JSON.stringify({ version: 1, choice: 'all', at: Date.now() }),
      );
    });
    // The production consent, goal eligibility and deduplication are exercised
    // without networking in scripts/verify-analytics.mjs.
    await page.goto('/teachers/t-http-1');
    await expect(page.getByRole('heading', { name: tutors[0].name })).toBeVisible();
    await expect.poll(() => calls.some(path => path === '/tutors/t-http-1')).toBe(true);
    await expect(page.locator('script[data-toprepet-analytics]')).toHaveCount(0);
    await page.goto('/teachers/t-hidden');
    await expect(page.getByRole('heading', { name: 'Анкета не найдена' })).toBeVisible();
    await expect.poll(() => calls.some(path => path === '/tutors/t-hidden')).toBe(true);
    await expect(page.locator('script[data-toprepet-analytics]')).toHaveCount(0);
    expect(externalRequests).toEqual([]);
  });
});
