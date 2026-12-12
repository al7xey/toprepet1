import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

// Only used in a disposable, loopback-only staging database.
const password = 'Test-only-local-42!';
const paymentAction =
  /оплатить|продлить|оформить подписку|подтвердить .*платёж/i;

export async function auditContactScreen(page: Page) {
  await expectNoHorizontalScroll(page);
  for (const role of ['button', 'link'] as const) {
    await expect(page.getByRole(role, { name: paymentAction })).toHaveCount(0);
  }
  // Same scope as e2e/quality.spec.ts. The brand palette isn't a contrast pass.
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .disableRules(['color-contrast'])
    .analyze();
  expect(
    scan.violations.map((v) => v.id + ': ' + v.nodes[0]?.target.join(' ')),
    page.url(),
  ).toEqual([]);
}

export async function register(page: Page, email: string) {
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
  await expect(page).toHaveURL(/\/onboarding\?next=/);
  await page.getByText('Для себя', { exact: true }).click();
  for (const question of ['Для кого занятия?', 'Какие предметы нужны?']) {
    await expect(page.getByRole('heading', { name: question })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Дальше' }).click();
  }
  await expect(
    page.getByRole('heading', { name: 'Какая цель?' }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Готово' }).click();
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
  await expect(page.getByText('Видна ученикам', { exact: true })).toBeVisible();
  await expect(
    page.getByText(/Сейчас размещение бесплатно для всех/),
  ).toBeVisible();
  await auditContactScreen(page);
}

export async function reopen(
  page: Page,
  email: string,
  name: string,
  text: string,
  answer: string,
) {
  await page.goto('/login');
  await page.getByLabel('Почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.locator('main button[type=submit]').click();
  await expect(page).not.toHaveURL(/\/login/);
  const me = await page.request.get(process.env.E2E_API_URL + '/auth/me');
  expect(await me.json()).toMatchObject({
    email,
    role: 'student',
    onboarded: true,
  });
  await page.goto('/me/chats');
  await page.locator('.tg-row').filter({ hasText: name }).click();
  const thread = page.locator('.tg-thread');
  for (const message of [text, answer]) {
    await expect(thread.getByText(message, { exact: true })).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
}
