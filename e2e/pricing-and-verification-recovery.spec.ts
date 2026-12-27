import { expect, test } from '@playwright/test';
import { randomUUID, randomBytes } from 'node:crypto';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const local = /^http:\/\/127\.0\.0\.1:\d+$/;

test('Pro сохраняет намерение зарегистрироваться преподавателем', async ({ page, baseURL }, info) => {
  test.skip(!!process.env.E2E_API_URL || !local.test(baseURL ?? ''), 'Локальное демо без создания аккаунта');
  await page.goto('/pricing');
  await page.getByRole('link', { name: 'Оформить Pro', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=.*product%3Dpro/);
  await page.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
  const roles = page.getByRole('group', { name: 'Роль аккаунта' });
  const teacher = roles.getByRole('tab', { name: 'Хочу преподавать', exact: true });
  await expect(teacher).toBeVisible();
  if (process.env.UX_CAPTURE_PRICING) await page.screenshot({ path: process.env.UX_CAPTURE_PRICING + '/pricing-pro-signup-' + info.project.name + '.png' });
  await expect(teacher).toHaveAttribute('aria-selected', 'true');
  await roles.getByRole('tab', { name: 'Хочу учиться', exact: true }).click();
  await expect(roles.getByRole('tab', { name: 'Хочу учиться', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('ученик не отправляется на экран несовместимого Pro', async ({ page, baseURL }, info) => {
  test.skip(!!process.env.E2E_API_URL || !local.test(baseURL ?? ''), 'Локальное демо');
  await login(page, 'student');
  await page.goto('/pricing');
  const pro = page.getByRole('article').filter({ has: page.getByRole('heading', { name: /^Pro / }) });
  await expect(pro).toBeVisible();
  if (process.env.UX_CAPTURE_PRICING) {
    await pro.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.UX_CAPTURE_PRICING + '/pricing-opposite-role-' + info.project.name + '.png' });
  }
  await expect(pro.getByRole('link', { name: 'Оформить Pro', exact: true })).toHaveCount(0);
  await expect(pro.getByText(/Доступен в режиме преподавателя/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Оформить Plus', exact: true })).toBeVisible();
});

test('недействительная ссылка подтверждения сохраняет явный путь за новым кодом', async ({ page, baseURL }, info) => {
  test.skip(!local.test(baseURL ?? ''), 'Локальная проверка');
  await page.goto('/auth/verify');
  const signIn = page.getByRole('link', { name: 'Войти и запросить код', exact: true });
  await expect(signIn).toBeVisible();
  if (process.env.UX_CAPTURE_PRICING) await page.screenshot({ path: process.env.UX_CAPTURE_PRICING + '/verification-recovery-' + info.project.name + '.png' });
  await expect(signIn).toHaveAttribute('href','/login');
  await signIn.click();
  await expect(page).toHaveURL(/\/login$/);
});

test('новый код можно запросить после входа и непосредственно из действующей неподтверждённой сессии', async ({ page, context, baseURL }) => {
  const api = process.env.E2E_API_URL ?? '';
  test.skip(!local.test(api) || !local.test(baseURL ?? '') || process.env.E2E_VERIFY_RECOVERY_HTTP !== '1', 'Только отдельный локальный Django с перехватом/заглушкой почты');
  await context.route('**/*', route => [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const email = randomUUID() + '@example.invalid';
  const password = randomBytes(32).toString('base64url');
  const signup = await page.request.post(api + '/auth/signup', {
    headers: { Origin: baseURL! }, data: { email, password, role: 'student', name: 'Проверочный ученик', termsVersion: SIGNUP_TERMS_VERSION }
  });
  expect(signup.status()).toBe(201);
  expect((await signup.json()).emailVerified).toBe(false);
  await context.clearCookies();
  await page.goto('/auth/verify?token=unusable-local-link');
  await page.getByRole('link', { name: 'Войти и запросить код', exact: true }).click();
  await page.getByLabel('Почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByRole('button', { name: 'Отправить код ещё раз' })).toBeEnabled();
  await page.goto('/auth/verify?token=unusable-local-link');
  const direct = page.getByRole('link', { name: 'Запросить новый код', exact: true });
  await expect(direct).toHaveAttribute('href', '/verify-email');
  await direct.click();
  await expect(page).toHaveURL(/\/verify-email$/);
  const [sent] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url() === api + '/auth/verify/resend'),
    page.getByRole('button', { name: 'Отправить код ещё раз' }).click(),
  ]);
  expect(sent.status()).toBe(204);
  await expect(page.getByRole('button', { name: 'Отправить код ещё раз' })).toBeDisabled();
  await expect(page.getByText(/^Повтор через \d+ с$/)).toBeVisible();
  const mail = await page.request.get(api + '/_test/email-token', { params: { email, kind: 'verify' } });
  expect(mail.ok()).toBe(true);
  await page.getByLabel('Код из письма').fill((await mail.json()).token);
  await page.getByRole('button', { name: 'Подтвердить почту', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/account$/);
});
