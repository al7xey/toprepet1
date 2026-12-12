import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

async function newStudent(page: Page, app: string, api: string) {
  const account = `direct-${randomUUID()}@example.invalid`;
  const password = 'Browser-direct-only-42!';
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
  await page.context().clearCookies();
  await login(page, account, password);
}

test('стенд: свободное время сразу подтверждено и видно в чате обоим', async ({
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
  await page.goto('/teachers/ekaterina-morozova/');
  const calendar = page.locator('.trh-pf-calendar');
  const days = calendar.getByRole('tab');
  const slots = calendar.locator('button.slot:enabled');
  await expect(days.first()).toBeVisible();
  for (let i = 0; i < (await days.count()) && !(await slots.count()); i++) {
    await days.nth(i).click();
  }
  await expect(slots.first()).toBeVisible();
  await slots.first().click();
  await page
    .getByRole('link', { name: 'Записаться на урок', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Запись на урок' }),
  ).toBeVisible();
  await expect(page.locator('.trk-summary')).not.toContainText(
    'Время не выбрано',
  );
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

  await page.getByRole('link', { name: 'Открыть чат', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const conversation = new URL(page.url()).pathname.split('/').pop();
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
    await tutor.goto('/tutor/chats/' + conversation);
    const received = tutor
      .locator('.tg-thread .tg-sys')
      .filter({ hasText: /Запись подтверждена: урок,.*МСК/ });
    await expect(received).toHaveCount(1);
    expect(await received.innerText()).toBe(await event.innerText());
  } finally {
    await other.close();
  }
});

test('стенд: занятое время можно заменить без выхода из формы записи', async ({
  browser,
  page,
  baseURL,
}) => {
  test.skip(
    !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''),
    'Только изолированный локальный Django и PostgreSQL',
  );
  const app = baseURL!;
  const other = await browser.newContext({ baseURL: app });
  try {
    const first = await other.newPage();
    await newStudent(first, app, api!);
    await newStudent(page, app, api!);
    const slotPicker = page.locator('.trk-slots');
    for (const student of [first, page]) {
      await student.goto('/book/ekaterina-morozova?kind=regular');
      await expect(student.locator('.trk-slots .slot').first()).toBeVisible();
    }
    const occupied = await slotPicker.locator('.slot').first().innerText();
    const day =
      (await slotPicker.getByRole('tab', { selected: true }).textContent()) ??
      '';
    for (const student of [first, page]) {
      const picker = student.locator('.trk-slots');
      await expect(picker.getByRole('tab', { selected: true })).toHaveText(day);
      await picker.getByRole('button', { name: occupied, exact: true }).click();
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
    await expect(slotPicker.getByRole('tab', { selected: true })).toHaveText(
      day,
    );
    await expect(
      slotPicker.getByRole('button', { name: occupied, exact: true }),
    ).toHaveCount(0);
    await expect(page.locator('.trk-summary')).toContainText(
      'Время не выбрано',
    );
    await expect(slotPicker.getByRole('button', { pressed: true })).toHaveCount(
      0,
    );
    const beforeRetry = await page.request.get(
      api + '/me/lessons?scope=upcoming',
      {
        headers: { Origin: app },
      },
    );
    expect(beforeRetry.status()).toBe(200);
    expect(await beforeRetry.json()).toEqual([]);
    await expect(page).toHaveURL(/\/book\/ekaterina-morozova\?kind=regular$/);

    await slotPicker.locator('.slot').first().click();
    await expect(conflict).toHaveCount(0);
    await expect(
      page.getByRole('checkbox', { name: /Согласен/ }),
    ).toBeChecked();
    const recovered = await confirm(page);
    expect(recovered.status()).toBe(201);
    const nextLesson = await recovered.json();
    expect(nextLesson).toMatchObject({ status: 'confirmed', payment: 'none' });
    expect(nextLesson.id).not.toBe(firstLesson.id);
    expect(nextLesson.start).not.toBe(firstLesson.start);
    await expect(
      page.getByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Открыть чат', exact: true }).click();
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
