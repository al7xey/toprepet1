import { randomBytes } from 'node:crypto';
import { readFileSync,writeFileSync,statSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

// Only used in a disposable, loopback-only staging database.
function fixturePassword(email:string, create:boolean) {
  const dir=process.env.E2E_NEW_STATE;
  if (!dir || (statSync(dir).mode & 0o077)!==0 || !/^smoke-[a-z0-9-]+@example\.invalid$/.test(email))
    throw new Error('Private disposable stage required');
  for (const name of ['E2E_API_URL','E2E_BASE_URL']) {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env[name]??'')) throw new Error('Loopback-only fixture');
  }
  const file=path.join(dir,email+'.credential');
  if (create) writeFileSync(file,randomBytes(32).toString('base64url'),{ flag:'wx',mode:0o600 });
  return readFileSync(file,'utf8');
}
const paymentAction =
  /оплатить|продлить|оформить подписку|подтвердить .*платёж/i;

export async function auditContactScreen(page: Page) {
  await expectNoHorizontalScroll(page);
  for (const role of ['button', 'link'] as const) {
    await expect(page.getByRole(role, { name: paymentAction })).toHaveCount(0);
  }
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  expect(
    scan.violations.map((v) => v.id + ': ' + v.nodes[0]?.target.join(' ')),
    page.url(),
  ).toEqual([]);
}

export async function register(page: Page, email: string) {
  const password=fixturePassword(email,true);
  await page.getByRole('link', { name: 'Зарегистрироваться' }).click();
  await page.getByLabel('Имя', { exact: true }).fill('Новый ученик');
  await page.getByLabel('Почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByLabel('Повторите пароль', { exact: true }).fill(password);
  await page.getByText(/Принимаю/).click();
  await auditContactScreen(page);
  const [signup] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === process.env.E2E_API_URL + '/auth/signup' &&
        r.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Создать аккаунт' }).click(),
  ]);
  expect(signup.status()).toBe(201);
  expect(await signup.json()).toMatchObject({
    email,
    role: 'student',
    onboarded: false,
  });
  await expect(page).toHaveURL(/\/me\/chats\/new\?/);
  await expect(page.getByRole('button',{name:'Отправить сообщение',exact:true})).toBeVisible();
  await expectNoHorizontalScroll(page);
}

export async function verifyFreeListing(page: Page) {
  const snapshot = await page.request.get(
    process.env.E2E_API_URL + '/tutor/placement',
  );
  expect(snapshot.status()).toBe(200);
  expect(await snapshot.json()).toMatchObject({
    mode: 'free',
    visible: true,
    endsAt: null,
    trialEndsAt: null,
    mockPriceRub: null,
    lastOrder: null,
  });
  await page.goto('/tutor/finance');
  const free = page.locator('.p-tutor-placement');
  await expect(free.getByRole('heading', { name: 'Анкета в каталоге', exact: true })).toBeVisible();
  await expect(free.getByText('Free', { exact: true })).toBeVisible();
  await expect(free.getByText('Видна ученикам', { exact: true })).toBeVisible();
  await expect(free.getByText('Бесплатное размещение · без карты и продления.', { exact: true })).toBeVisible();
  const lessons = page.locator('.p-tutor-payment');
  await expect(lessons.getByRole('heading', { name: 'Оплата занятий', exact: true })).toBeVisible();
  await expect(lessons.getByText(/Ученик платит вам напрямую.*не принимает оплату за уроки и не берёт комиссию/)).toBeVisible();
  // No mandatory payment/renewal action is allowed for this placement;
  // the existing contact audit remains strict for both links and buttons.
  await auditContactScreen(page);
}

export async function reopen(
  page: Page,
  email: string,
  name: string,
  text: string,
  answer: string,
) {
  const password=fixturePassword(email,false);
  await page.goto('/login');
  await page.getByLabel('Почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.locator('main button[type=submit]').click();
  await expect(page).not.toHaveURL(/\/login/);
  const me = await page.request.get(process.env.E2E_API_URL + '/auth/me');
  expect(await me.json()).toMatchObject({
    email,
    role: 'student',
    onboarded: false,
  });
  await page.goto('/me/chats');
  await page.locator('.tg-row').filter({ hasText: name }).click();
  const thread = page.locator('.tg-thread');
  for (const message of [text, answer]) {
    await expect(thread.getByText(message, { exact: true })).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
}

/** Availability is initially visible. Check both disclosure states and leave it open. */
export async function exerciseScheduleDisclosure(page: Page) {
  const calendar = page.getByRole('region', { name: 'Расписание занятий', exact: true });
  const hide = page.getByRole('button', { name: 'Скрыть расписание', exact: true });
  const show = page.getByRole('button', { name: 'Расписание', exact: true });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(calendar).toBeVisible();
  const touch = await page.evaluate(() => matchMedia('(pointer:coarse)').matches);
  if (touch) await hide.tap(); else await hide.click();
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await expect(calendar).toBeHidden();
  if (touch) await show.tap(); else await show.click();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(calendar).toBeVisible();
}
