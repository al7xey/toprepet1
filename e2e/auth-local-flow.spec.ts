import { expect, test } from '@playwright/test';

const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
const backend = process.env.E2E_AUTH_CAPTURE_ORIGIN;
test.setTimeout(90000);
for (const role of ['student', 'tutor'] as const) {
  test(`Локальный Django: форма входа → регистрация ${role} → код → сброс → вход`, async ({ page, context, baseURL }, info) => {
    test.skip(!loopback.test(backend ?? '') || !loopback.test(baseURL ?? ''), 'Только изолированный Django с почтой в памяти');
    const email = `qa-auth-${role}-${info.project.name}-${Date.now()}@example.invalid`;
    const password = 'Synthetic-auth-layout-19!';
    const newPassword = 'Synthetic-auth-layout-42!';
    const allowedOrigins = [new URL(baseURL!).origin, backend];
    await context.route('**/*', (route) => allowedOrigins.includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const token = async (kind: 'verify' | 'reset') => {
      const response = await page.request.get(`${backend}/_test/email-token`, { params: { email, kind } });
      expect(response.status()).toBe(200);
      const data = await response.json() as { token?: string };
      expect(data.token).toBeTruthy();
      return data.token!;
    };
    const screen = async (key: string) => {
      const path = process.env.E2E_AUTH_QA_SHOTS;
      if (path) await page.screenshot({ path: `${path}/${key}-${role}-${info.project.name}.png` });
    };
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible({ timeout: 30000 });
    await page.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
    const card = page.locator('.trk-auth-card');
    const signup = card.getByRole('button', { name: 'Создать аккаунт', exact: true });
    await card.getByRole('tab', { name: role === 'tutor' ? 'Хочу преподавать' : 'Хочу учиться' }).click();
    await card.getByLabel('Имя', { exact: true }).fill('Синтетическая проверка');
    await card.getByLabel('Почта', { exact: true }).fill(email);
    await card.getByLabel('Пароль', { exact: true }).fill(password);
    await card.getByLabel('Повторите пароль', { exact: true }).fill(password);
    await card.getByText('Принимаю правила регистрации', { exact: true }).click();
    await signup.click();
    await expect(page.getByRole('heading', { name: 'Проверьте почту', exact: true })).toBeVisible();
    await screen('verify-code');
    const confirm = card.getByRole('button', { name: 'Подтвердить почту', exact: true });
    const code = card.getByLabel('Код из письма', { exact: true });
    const received = await token('verify');
    await code.fill(received === '000000' ? '999999' : '000000');
    await confirm.click();
    await expect(card.getByRole('alert')).toBeInViewport();
    await screen('verify-code-error');
    await code.fill(received);
    await confirm.click();
    await expect(page).toHaveURL(role === 'student' ? /\/onboarding(?:\?|$)/ : /\/tutor\/profile\/edit(?:\?|$)/);
    if (role === 'student') {
      await page.getByRole('button', { name: 'Дальше', exact: true }).click();
      await page.getByRole('button', { name: 'Пропустить выбор предметов', exact: true }).click();
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await expect(page).toHaveURL(/\/teachers\/?$/);
    }

    await context.clearCookies();
    await page.goto('/login');
    await page.getByRole('link', { name: 'Забыли пароль?', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Сброс пароля', exact: true })).toBeVisible();
    await card.getByLabel('Почта', { exact: true }).fill(email);
    await card.getByRole('button', { name: 'Отправить ссылку' }).click();
    await expect(card.getByRole('heading', { name: 'Проверьте почту', exact: true })).toBeVisible();
    const reset = await token('reset');
    await page.goto(`/reset-password?token=${encodeURIComponent(reset)}`);
    await card.getByLabel('Новый пароль', { exact: true }).fill(newPassword);
    await screen('reset-new-password');
    await card.getByRole('button', { name: 'Сохранить пароль', exact: true }).click();
    await expect(page).toHaveURL(/\/login\/?$/);
    await card.getByLabel('Почта', { exact: true }).fill(email);
    await card.getByLabel('Пароль', { exact: true }).fill(newPassword);
    await card.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page).not.toHaveURL(/\/verify-email/);
  });
}
