import { randomBytes, randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

async function newStudent(page: Page, app: string, api: string) {
  const account = `direct-${randomUUID()}@example.invalid`;
  const password = randomBytes(32).toString('base64url');
  await page
    .context()
    .route('**/*', (route) =>
      [app, api].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
  const headers = { Origin: app };
  const signup = await page.request.post(api + '/auth/signup', {
    headers,
    data: {
      termsVersion: SIGNUP_TERMS_VERSION,
      email: account,
      password,
      name: 'Проверочный ученик',
      role: 'student',
    },
  });
  expect(signup.status()).toBe(201);
  expect(
    (
      await page.request.post(api + '/me/onboarding', {
        headers,
        data: {
          forWhom: 'Для себя',
          subjects: ['Английский язык'],
          goal: 'Экзамен',
        },
      })
    ).status(),
  ).toBe(200);
  // Onboarding confirms that the cookie returned by signup authenticates the
  // browser context. UI login and restart are covered in release-smoke.
}

// A document load does not mean that React has received the schedule or
// conversation yet. Observe the actual response before checking its rendering.
async function openWithData(page: Page, path: string, endpoint: string) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        response.url().split('?')[0] === api + endpoint,
    ),
    page.goto(path),
  ]);
  expect(response.status()).toBe(200);
  await response.finished();
}

async function openBookingChat(page: Page) {
  const [messages] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        response.url().startsWith(api + '/conversations/') &&
        new URL(response.url()).pathname.endsWith('/messages'),
    ),
    page.getByRole('link', { name: 'Открыть чат', exact: true }).click(),
  ]);
  expect(messages.status()).toBe(200);
  await messages.finished();
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const conversation = new URL(page.url()).pathname.split('/').pop();
  expect(new URL(messages.url()).pathname).toBe(
    '/conversations/' + conversation + '/messages',
  );
  return conversation;
}

test('TRD-190: стенд: свободное время сразу подтверждено и видно в чате обоим', async ({
  browser,
  page,
  baseURL,
}) => {
  test.skip(
    !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''),
    'Только изолированный локальный Django и PostgreSQL',
  );
  const app = baseURL!;
  await newStudent(page, app, api!);
  await openWithData(
    page,
    '/teachers/ekaterina-morozova/',
    '/tutors/ekaterina-morozova/slots',
  );
  const schedule = page.getByRole('button', { name: 'Расписание', exact: true });
  await expect(schedule).toHaveAttribute('aria-expanded', 'false');
  await schedule.click();
  const calendar = page.getByRole('region', { name: 'Расписание занятий' });
  const days = calendar.getByRole('tab');
  const slots = calendar.locator('button.slot:enabled');
  await expect(days.first()).toBeVisible();
  for (let i = 0; i < (await days.count()) && !(await slots.count()); i++) {
    await days.nth(i).click();
  }
  await expect(slots.first()).toBeVisible();
  const day = await calendar
    .getByRole('tab', { selected: true })
    .getAttribute('aria-label');
  const time = await slots.first().innerText();
  await slots.first().click();
  await page
    .getByRole('link', { name: 'Записаться на урок', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Запись на урок' }),
  ).toBeVisible();
  // A loading message is not proof that the selected slot survived navigation.
  await expect(page.locator('.trk-summary')).toContainText(`${day}, ${time}`);
  await page.locator('label.trk-check > i').click();
  const response = page.waitForResponse(
    (response) =>
      response.url() === api + '/bookings' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Записаться', exact: true }).click();
  const posted = await response;
  expect(posted.status()).toBe(201);
  const lesson = await posted.json();
  expect(lesson).toMatchObject({ status: 'confirmed', payment: 'none' });
  expect(lesson.confirmBy).toBeFalsy();
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена', exact: true }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);

  const conversation = await openBookingChat(page);
  const event = page
    .locator('.tg-thread .tg-sys')
    .filter({ hasText: /Запись подтверждена: урок,.*МСК/ });
  await expect(event).toHaveCount(1);

  const other = await browser.newContext({ baseURL: app });
  try {
    await other.route('**/*', (route) =>
      [app, api].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
    const tutor = await other.newPage();
    await login(tutor, 'tutor');
    await openWithData(
      tutor,
      '/tutor/chats/' + conversation,
      '/conversations/' + conversation + '/messages',
    );
    const received = tutor
      .locator('.tg-thread .tg-sys')
      .filter({ hasText: /Запись подтверждена: урок,.*МСК/ });
    await expect(received).toHaveCount(1);
    expect(await received.innerText()).toBe(await event.innerText());
  } finally {
    await other.close();
  }
});

// Each race needs its own real schedule. The seeded tutor's remaining times
// depend on previous bookings, the weekday, and the two-hour lead time.
async function publishTutor(
  teacher: APIRequestContext,
  app: string,
  api: string,
  lastSlot: boolean,
) {
  const headers = { Origin: app };
  expect(
    (
      await teacher.post(api + '/auth/signup', {
        headers,
        data: {
          termsVersion: SIGNUP_TERMS_VERSION,
          email: `booking-${randomUUID()}@example.invalid`,
          password: randomBytes(32).toString('base64url'),
          name: 'Проверочный репетитор',
          role: 'tutor',
        },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await teacher.patch(api + '/tutor/profile', {
        headers,
        data: {
          about: 'Помогаю с английским языком.',
          subjects: ['Английский язык'],
          price: 1800,
        },
      })
    ).status(),
  ).toBe(200);
  // UTC + 2 and + 3 days are consecutive, future Moscow dates even near
  // midnight. Never let today's slots expire between the two browsers.
  const weekday = new Date().getUTCDay();
  const schedule = api + '/tutor/schedule';
  expect(
    (
      await teacher.put(schedule, {
        headers,
        data: {
          days: [2, 3].map((offset) => ({
            weekday: (weekday + offset) % 7 || 7,
            intervals: [{ from: '10:00', to: lastSlot ? '11:00' : '12:00' }],
          })),
        },
      })
    ).status(),
  ).toBe(200);
  const published = await teacher.post(api + '/tutor/profile/submit', {
    headers,
  });
  expect(published.status()).toBe(200);
  const { slug, status } = await published.json();
  expect(status).toBe('published');
  return { slug: slug as string, schedule };
}

for (const lastSlot of [false, true]) {
  const title = lastSlot
    ? 'стенд: если заняли последнее время дня, можно записаться на следующий день'
    : 'стенд: занятое время можно заменить без выхода из формы записи';
  test(title, async ({ browser, page, request, baseURL }) => {
    test.skip(
      !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''),
      'Только изолированный локальный Django и PostgreSQL',
    );
    const app = baseURL!;
    const { slug } = await publishTutor(request, app, api!, lastSlot);
    const path = '/book/' + slug + '?kind=regular';
    const other = await browser.newContext({ baseURL: app });
    try {
      const first = await other.newPage();
      await newStudent(first, app, api!);
      await newStudent(page, app, api!);
      const slotPicker = page.locator('.trk-slots');
      const days = slotPicker.getByRole('tab');
      // Keep a non-first day selected when it has an alternative. If there is
      // only one time per day, deplete the first day and expect the next one.
      for (const student of [first, page]) {
        await openWithData(student, path, '/tutors/' + slug + '/slots');
        const picker = student.locator('.trk-slots');
        if (!lastSlot) await picker.getByRole('tab').nth(1).click();
        await expect(picker.locator('.slot')).toHaveText(
          lastSlot ? ['10:00'] : ['10:00', '11:00'],
        );
      }
      const firstDay = await days.nth(0).getAttribute('aria-label');
      const secondDay = await days.nth(1).getAttribute('aria-label');
      if (!firstDay || !secondDay || firstDay === secondDay)
        throw new Error('В календаре ожидаются две разные подписанные даты.');

      for (const student of [first, page]) {
        const picker = student.locator('.trk-slots');
        await expect(
          picker.getByRole('tab', { selected: true }),
        ).toHaveAttribute('aria-label', lastSlot ? firstDay : secondDay);
        await picker
          .getByRole('button', { name: '10:00', exact: true })
          .click();
        await student
          .getByText('Согласен(на) с правилами', { exact: false })
          .click();
      }
      async function confirm(student: Page) {
        const posted = student.waitForResponse(
          (response) =>
            response.url() === api + '/bookings' &&
            response.request().method() === 'POST',
        );
        await student
          .getByRole('button', { name: 'Записаться', exact: true })
          .click();
        return posted;
      }
      const won = await confirm(first);
      expect(won.status()).toBe(201);
      const firstLesson = await won.json();
      await expect(
        first.getByRole('heading', { name: 'Запись подтверждена' }),
      ).toBeVisible();

      const rejected = await confirm(page);
      expect(rejected.status()).toBe(409);
      expect(await rejected.json()).toMatchObject({ code: 'slot_taken' });
      const conflict = page
        .getByRole('alert')
        .filter({ hasText: 'Это время уже занято. Выберите другое.' });
      await expect(
        page.getByRole('region', { name: 'Когда' }).getByRole('alert'),
      ).toHaveText('Это время уже занято. Выберите другое.');
      await expect(conflict).toBeInViewport();
      await expect(conflict.locator('..')).toBeFocused();
      await expect(
        slotPicker.getByRole('tab', { selected: true }),
      ).toHaveAttribute('aria-label', secondDay);
      if (lastSlot)
        await expect(
          slotPicker.getByRole('tab', { name: firstDay, exact: true }),
        ).toHaveCount(0);
      // The same clock time on the next day is a different, valid slot.
      await expect(slotPicker.locator('.slot')).toHaveText([
        lastSlot ? '10:00' : '11:00',
      ]);
      await expect(page.locator('.trk-summary')).toContainText(
        'Время не выбрано',
      );
      await expect(
        slotPicker.getByRole('button', { pressed: true }),
      ).toHaveCount(0);
      const beforeRetry = await page.request.get(
        api + '/me/lessons?scope=upcoming',
        {
          headers: { Origin: app },
        },
      );
      expect(beforeRetry.status()).toBe(200);
      expect(await beforeRetry.json()).toEqual([]);
      await expect(page).toHaveURL(app + path);

      await slotPicker.locator('.slot').first().click();
      await expect(conflict).toHaveCount(0);
      await expect(
        page.getByRole('checkbox', { name: /Согласен/ }),
      ).toBeChecked();
      const recovered = await confirm(page);
      expect(recovered.status()).toBe(201);
      const nextLesson = await recovered.json();
      expect(nextLesson).toMatchObject({
        status: 'confirmed',
        payment: 'none',
      });
      expect(nextLesson.id).not.toBe(firstLesson.id);
      const elapsedHours =
        (Date.parse(nextLesson.start) - Date.parse(firstLesson.start)) /
        3_600_000;
      expect(elapsedHours).toBe(lastSlot ? 24 : 1);
      await expect(
        page.getByRole('heading', { name: 'Запись подтверждена' }),
      ).toBeVisible();
      await openBookingChat(page);
      await expect(
        page.locator('.tg-thread .tg-sys').filter({
          hasText: /Запись подтверждена: урок,.*МСК/,
        }),
      ).toHaveCount(1);
      await expectNoHorizontalScroll(page);
    } finally {
      await other.close();
    }
  });
}

test('запись: смена дня снимает выбор времени предыдущего дня', async ({
  page,
  baseURL,
}) => {
  test.skip(
    !loopback.test(baseURL ?? '') || (!!api && !loopback.test(api)),
    'Только демо или изолированный локальный Django',
  );
  const app = baseURL!;
  const path = '/book/ekaterina-morozova?kind=regular';
  if (api) {
    await newStudent(page, app, api);
    await openWithData(page, path, '/tutors/ekaterina-morozova/slots');
  } else {
    await login(page, 'student');
    await page.goto(path);
  }
  const calendar = page.getByRole('region', { name: 'Когда' });
  const summary = page.locator('.trk-summary');
  const timeButtons = calendar.locator('.slot');
  const days = calendar.getByRole('tab');
  const confirm = page.getByRole('button', { name: 'Записаться', exact: true });
  await expect(days.nth(1)).toBeVisible();
  await timeButtons.first().click();
  await expect(summary).not.toContainText('Время не выбрано');
  await page.getByText('Согласен(на) с правилами').click();

  await days.nth(1).click();
  await expect(days.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(summary).toContainText('Время не выбрано');
  await confirm.click();
  await expect(
    calendar.getByText('Выберите время', { exact: true }),
  ).toBeVisible();
  if (api) {
    const before = await page.request.get(api + '/me/lessons?scope=upcoming', {
      headers: { Origin: app },
    });
    expect(before.status()).toBe(200);
    expect(await before.json()).toEqual([]);
  } else {
    await expect(page).toHaveURL(/\/book\/ekaterina-morozova\?kind=regular$/);
  }

  await timeButtons.first().click();
  await expect(summary).not.toContainText('Время не выбрано');
  const posted = api
    ? page.waitForResponse(
        (response) =>
          response.url() === api + '/bookings' &&
          response.request().method() === 'POST',
      )
    : null;
  await confirm.click();
  if (posted) {
    const result = await posted;
    expect(result.status()).toBe(201);
    expect(await result.json()).toMatchObject({
      status: 'confirmed',
      payment: 'none',
    });
  }
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена' }),
  ).toBeVisible();
});

test('стенд: если свободного времени нет, можно сразу написать репетитору', async ({
  browser,
  page,
  baseURL,
}) => {
  test.skip(
    !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''),
    'Только изолированный локальный Django и PostgreSQL',
  );
  const app = baseURL!;
  const headers = { Origin: app };
  const teacher = await browser.newContext({ baseURL: app });
  await teacher.route('**/*', (route) =>
    [app, api].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  try {
    const tutor = await teacher.newPage();
    const { slug, schedule } = await publishTutor(
      teacher.request,
      app,
      api!,
      false,
    );
    expect(
      (
        await teacher.request.put(schedule, { headers, data: { days: [] } })
      ).status(),
    ).toBe(200);
    await newStudent(page, app, api!);
    await openWithData(
      page,
      `/book/${slug}?kind=regular`,
      '/tutors/' + slug + '/slots',
    );
    const calendar = page.getByRole('region', { name: 'Когда' });
    await expect(
      calendar.getByText('На ближайшие 14 дней нет свободного времени', {
        exact: false,
      }),
    ).toBeVisible();
    const write = calendar.getByRole('link', {
      name: 'Написать репетитору',
      exact: true,
    });
    await expect(write).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Записаться', exact: true }),
    ).toHaveCount(0);
    await expectNoHorizontalScroll(page);

    await write.click();
    const input = page.getByLabel('Сообщение', { exact: true });
    await expect(input).toHaveValue('');
    const message = 'Подскажите, когда появится время для урока?';
    await input.fill(message);
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(
      page.locator('.tg-thread').getByText(message, { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
    const conversation = new URL(page.url()).pathname.split('/').pop();
    await openWithData(
      tutor,
      '/tutor/chats/' + conversation,
      '/conversations/' + conversation + '/messages',
    );
    await expect(
      tutor.locator('.tg-thread').getByText(message, { exact: true }),
    ).toHaveCount(1);

    const lessons = await page.request.get(api + '/me/lessons?scope=upcoming', {
      headers,
    });
    expect(lessons.status()).toBe(200);
    expect(await lessons.json()).toEqual([]);
  } finally {
    await teacher.close();
  }
});
