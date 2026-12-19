import { expect, test } from '@playwright/test';

const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
const backend = process.env.E2E_AUTH_CAPTURE_ORIGIN;
test.setTimeout(90000);
for (const role of ['student', 'tutor'] as const) {
  test(`Локальный Django: форма входа → регистрация ${role} → код → сброс → вход`, async ({ page, context, baseURL }, info) => {
    test.skip(!loopback.test(backend ?? '') || !loopback.test(baseURL ?? ''), 'Только изолированный Django с почтой в памяти');
    const check = expect.configure({ timeout: 20000 });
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
    page.setDefaultTimeout(18000);
    await page.goto('/');
    await check(page.locator('header .logo').first()).toBeVisible();
    const entry = page.getByRole('link', { name: 'Войти', exact: true }).first();
    if (!await entry.isVisible()) await page.getByRole('button', { name: 'Открыть меню' }).click();
    await page.locator('a[href="/login"]:visible').first().press('Enter');
    await check(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible({ timeout: 30000 });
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
    await check(page.getByRole('heading', { name: 'Проверьте почту', exact: true })).toBeVisible();
    await screen('verify-code');
    const confirm = card.getByRole('button', { name: 'Подтвердить почту', exact: true });
    const code = card.getByLabel('Код из письма', { exact: true });
    const received = await token('verify');
    await code.fill(received === '000000' ? '999999' : '000000');
    await confirm.click();
    await check(card.getByRole('alert')).toBeInViewport();
    await screen('verify-code-error');
    await code.fill(received);
    await confirm.click();
    await check(page).toHaveURL(role === 'student' ? /\/onboarding(?:\?|$)/ : /\/tutor\/profile\/edit(?:\?|$)/);
    if (role === 'student') {
      await page.getByRole('button', { name: 'Дальше', exact: true }).click();
      await page.getByRole('button', { name: 'Пропустить выбор предметов', exact: true }).click();
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await check(page).toHaveURL(/\/teachers\/?$/);
    }

    if (role === 'tutor') {
      const advance = page.getByRole('button', { name: 'Дальше', exact: true });
      await page.getByLabel('Коротко о вас', { exact: true }).fill('Подготовка по математике');
      await page.getByLabel('О себе', { exact: true }).fill('Разбираем задачи по шагам и учимся самостоятельно находить решения.');
      await advance.click();
      await page.getByRole('button', { name: 'Математика', exact: true }).click();
      await page.locator('[data-group="levels"] button').first().click();
      await page.getByLabel('Опыт преподавания').selectOption({ index: 1 });
      await advance.click();
      await page.getByLabel('Цена за урок, ₽').fill('1400');
      await advance.click();
      await page.getByRole('button', { name: 'Добавить время' }).first().click();
      await advance.click();
      await check(page).toHaveURL(/step=5/);
      await screen('tutor-preview');
    }
    await page.goto(role === 'student' ? '/me/account/settings' : '/tutor/account/settings');
    const exit = page.getByRole('button', { name: 'Выйти', exact: true });
    await exit.first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Выйти', exact: true }).click();
    await check(page).not.toHaveURL(/settings/);
    const destination = role === 'student' ? '/me/history' : '/tutor/schedule';
    await page.goto(destination);
    await check(page).toHaveURL(/login.*next=/);
    await card.getByLabel('Почта', {exact:true}).fill(email);
    const pass = card.getByLabel('Пароль', {exact:true});
    await pass.fill(password + 'wrong');
    await pass.press('Enter');
    await check(card.getByRole('alert')).toBeVisible();
    await check(card.getByLabel('Почта', {exact:true})).toHaveValue(email);
    await pass.fill(password);
    await pass.press('Enter');
    await check(page).toHaveURL(baseURL + destination);
    await context.clearCookies();
    await page.goto('/login');
    await page.getByRole('link', { name: 'Забыли пароль?', exact: true }).click();
    await check(page.getByRole('heading', { name: 'Сброс пароля', exact: true })).toBeVisible();
    await card.getByLabel('Почта', { exact: true }).fill(email);
    await card.getByRole('button', { name: 'Отправить ссылку' }).click();
    await check(card.getByRole('heading', { name: 'Проверьте почту', exact: true })).toBeVisible();
    const reset = await token('reset');
    await page.goto(`/reset-password?token=${encodeURIComponent(reset)}`);
    await card.getByLabel('Новый пароль', { exact: true }).fill(newPassword);
    await screen('reset-new-password');
    await card.getByRole('button', { name: 'Сохранить пароль', exact: true }).click();
    await check(page).toHaveURL(/\/login\/?$/);
    await card.getByLabel('Почта', { exact: true }).fill(email);
    await card.getByLabel('Пароль', { exact: true }).fill(newPassword);
    await card.getByRole('button', { name: 'Войти', exact: true }).click();
    await check(page).not.toHaveURL(/\/login/);
    await check(page).not.toHaveURL(/\/verify-email/);
  });
}
