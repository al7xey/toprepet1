import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { auditContactScreen } from './fresh-contact';

type Entry = 'learn' | 'search';

// Each student has a distinct entry + width. No browser storage, cookies, or
// credentials are transferred to the restarted application.
function receipt(page: Page, source: Entry) {
  return join(
    process.env.E2E_NEW_STATE!,
    `${source}-${page.viewportSize()!.width}.json`,
  );
}

async function bookingEvent(page: Page) {
  const event = page
    .locator('.tg-thread .tg-sys')
    .filter({ hasText: /Запись подтверждена: урок,.*МСК/ });
  await expect(event).toHaveCount(1, { timeout: 15_000 });
  await expect(event).toBeVisible();
  return event.innerText();
}

export async function bookFromChat(
  page: Page,
  teacher: Page,
  source: Entry,
  tutor: string,
  name: string,
  chatId: string,
) {
  await page
    .getByRole('link', { name: 'Анкета: ' + name, exact: true })
    .click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const toggle = page.getByRole('button',{name:'Расписание',exact:true});
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.click();
  const calendar = page.getByRole('region',{name:'Расписание занятий'});
  const days = calendar.getByRole('tab');
  const slots = calendar.locator('button.slot:enabled');
  await expect(days.first()).toBeVisible();
  for (let i = 0; i < (await days.count()) && !(await slots.count()); i++) {
    await days.nth(i).click();
  }
  await slots.first().click();
  const choice = page.locator('.trh-pf-chosen');
  await expect(choice).toContainText(/Выбрано: .*МСК/);
  const label = (await choice.innerText()).replace(/^Выбрано: | МСК$/g, '');
  // Pause only the real loopback calendar response. The form must distinguish
  // a slot being validated from a user who has not selected any time.
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route(
    (url) =>
      url.origin === process.env.E2E_API_URL &&
      url.pathname === '/tutors/' + tutor + '/slots',
    async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await paused;
      await route.continue();
    },
  );
  try {
    await page
      .getByRole('link', { name: 'Записаться на урок', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Запись на урок' }),
    ).toBeVisible();
    await expect(page.locator('.trk-summary')).toContainText(
      'Проверяем выбранное время…',
    );
    await expect(
      page.getByRole('button', { name: 'Записаться', exact: true }),
    ).toBeDisabled();
  } finally {
    resume();
  }
  const chosenStart = new URL(page.url()).searchParams.get('start');
  expect(chosenStart).toBeTruthy();
  await expect(page.locator('.trk-summary')).toContainText(label, {
    timeout: 15_000,
  });
  await auditContactScreen(page);
  await page.locator('label.trk-check > i').click();
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === process.env.E2E_API_URL + '/bookings' &&
        r.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Записаться', exact: true }).click(),
  ]);
  expect(response.status()).toBe(201);
  const lesson = await response.json();
  expect(lesson).toMatchObject({
    tutorId: tutor,
    status: 'confirmed',
    payment: 'none',
    kind: 'regular',
    id: expect.any(String),
    start: chosenStart,
  });
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена', exact: true }),
  ).toBeVisible();
  await auditContactScreen(page);
  await page.getByRole('link', { name: 'Открыть чат', exact: true }).click();
  await expect(page).toHaveURL('/me/chats/' + chatId);
  const event = await bookingEvent(page);
  // The recipient already has the conversation open. Exercise delivery by the
  // live poll (5s) or visibility change, not by forcing a browser reload.
  await teacher.bringToFront();
  expect(await bookingEvent(teacher)).toBe(event);
  const { id, start } = lesson;
  await writeFile(
    receipt(page, source),
    JSON.stringify({ id, start, event, chatId }),
    { flag: 'wx' },
  );
}

export async function verifyBookingAfterRestart(
  page: Page,
  source: Entry,
  tutor: string,
  name: string,
) {
  const { id, start, event, chatId } = JSON.parse(
    await readFile(receipt(page, source), 'utf8'),
  );
  await expect(page).toHaveURL('/me/chats/' + chatId);
  expect(await bookingEvent(page)).toBe(event);
  const lessons = await page.request.get(
    process.env.E2E_API_URL + '/me/lessons?scope=upcoming',
  );
  expect(lessons.status()).toBe(200);
  expect(await lessons.json()).toEqual([
    expect.objectContaining({
      id,
      start,
      tutorId: tutor,
      status: 'confirmed',
      payment: 'none',
      kind: 'regular',
    }),
  ]);
  await page.goto('/me/lessons');
  const lesson = page.locator(`.trk-lesson-link[href="/me/lessons/${id}"]`);
  await expect(lesson).toBeVisible();
  await auditContactScreen(page);
  await lesson.click();
  await expect(page).toHaveURL('/me/lessons/' + id);
  await expect(page.locator('.trk-lesson-summary')).toContainText(name);
  await expect(
    page.getByText('Подтверждён', { exact: true }),
  ).toBeVisible();
  await auditContactScreen(page);
}
