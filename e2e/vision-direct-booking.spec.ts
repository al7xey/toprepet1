import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;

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
