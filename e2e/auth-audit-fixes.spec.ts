import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

const backend = process.env.E2E_AUTH_CAPTURE_ORIGIN;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;

test.beforeEach(({ baseURL }) => {
  test.skip(!backend || !local.test(backend) || !local.test(baseURL ?? ''), 'Только локальный Django с изолированной БД и почтой в памяти');
});

test('Регистрация: правила пароля, код и ограничение предметов на шаге выбора', async ({ context, page, baseURL }, info) => {
  const localOrigins = [new URL(baseURL!).origin, backend];
  await context.route('**/*', route => localOrigins.includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const shot = async (label: string) => {
    const dir = process.env.E2E_AUTH_QA_SHOTS;
    if (dir) await page.screenshot({path: `${dir}/auth-${label}-${info.project.name}.png`});
  };
  await page.goto('/signup');
  const email = `qa-fixes-${info.project.name}-${Date.now()}@example.invalid`;
  const pass = page.getByLabel('Пароль', {exact: true});
  const repeat = page.getByLabel('Повторите пароль', {exact: true});
  const submit = page.getByRole('button', {name:'Создать аккаунт',exact:true});
  await page.getByLabel('Имя', {exact:true}).fill('Тест');
  await page.getByLabel('Почта', {exact:true}).fill(email);
  await page.getByText('Принимаю правила регистрации', {exact:true}).click();
  await expect(pass).toHaveAttribute('autocomplete','new-password');
  let signupCalls = 0;
  page.on('request', request => { if (request.method() === 'POST' && request.url() === backend + '/auth/signup') signupCalls++; });
  for (const [value, message] of [
    ['12345678901234567','Пароль не может состоять только из цифр.'],
    ['Password123','Этот пароль слишком распространён. Выберите другой.'],
  ]) {
    await pass.fill(value); await repeat.fill(value); await submit.click();
    await expect(pass).toHaveAccessibleDescription(message);
    await expect(pass).toHaveAttribute('aria-invalid','true');
    await expect(pass).toBeFocused();
    await expect(page.getByRole('meter')).toHaveCount(0);
    await shot(value === 'Password123' ? 'common' : 'numeric');
  }
  expect(signupCalls).toBe(1); // Numeric rejected locally; the common password was rejected by the real server.
  const allowed = ' ' + randomBytes(32).toString('base64url') + ' ';
  await pass.fill(allowed); await repeat.fill(allowed); await submit.click();
  await expect(page.getByRole('heading', {name:'Проверьте почту'})).toBeVisible();
  const mail = await page.request.get(backend + '/_test/email-token', {params: {email, kind:'verify'}});
  expect(mail.ok()).toBe(true);
  await page.getByLabel('Код из письма').fill((await mail.json()).token);
  await page.getByRole('button', {name:'Подтвердить почту'}).click();
  await expect(page).toHaveURL(/\/me\/account$/);
  await expect(page.getByRole('region',{name:'Личные данные'})).toContainText(email);
  // Optional form: entering it explicitly must still enforce the selection limit.
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByRole('button', {name:'Дальше',exact:true}).click();
  const picker = page.locator('.trk-subject-picker');
  const options = picker.locator('fieldset button');
  for (let index = 0; index < 12; ++index) await options.nth(index).click();
  await expect(options.nth(12)).toBeDisabled();
  await expect(picker.getByRole('status')).toContainText('Выбрано 12 из 12');
  await picker.getByLabel('Другой предмет').fill('Шахматы');
  const add = picker.getByRole('button',{name:'Добавить'});
  await expect(add).toBeDisabled();
  await picker.getByLabel('Другой предмет').press('Enter');
  await expect(picker.getByLabel('Другой предмет')).toHaveValue('Шахматы');
  await expect(picker.locator('[aria-pressed=true]')).toHaveCount(12);
  await shot('subjects-limit');
  await options.nth(0).click(); await add.click();
  await expect(picker.getByRole('button',{name:'Шахматы'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Дальше',exact:true}).click();
  await page.getByRole('button',{name:'Готово',exact:true}).click();
  await expect(page).toHaveURL(/\/teachers\/?$/);
  for (const href of ['/auth/verify','/auth/verify?token=unusable-local-link']) {
    await page.goto(href);
    await expect(page.getByRole('heading',{name:'Ваша почта уже подтверждена'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Войти и запросить код'})).toHaveCount(0);
    await page.getByRole('link',{name:'Перейти в кабинет'}).click();
    await expect(page).not.toHaveURL(/auth\/verify|\/login/);
  }
  await context.clearCookies();
  await page.goto('/auth/verify');
  await expect(page.getByRole('link',{name:'Войти и запросить код'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Ваша почта уже подтверждена'})).toHaveCount(0);
});

test('Восстановление: ошибка сети оставляет форму; непригодная ссылка ведёт за новым письмом', async ({ page }) => {
  await page.goto('/reset-password?token=unusable-local-link&next=%2Fme%2Fhistory');
  const pass = page.getByLabel('Новый пароль', {exact:true});
  const save = page.getByRole('button',{name:'Сохранить пароль'});
  await pass.fill(randomBytes(32).toString('base64url'));
  const endpoint = backend + '/auth/password-reset/confirm';
  await page.route(endpoint, route => route.fulfill({status:503, contentType:'application/json',body:JSON.stringify({message:'Временная ошибка',code:'unavailable'})}));
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Временная ошибка');
  await expect(save).toBeEnabled();
  await page.unroute(endpoint);
  await save.click();
  await expect(page.getByRole('heading',{name:'Ссылка больше не действует'})).toBeFocused();
  await expect(save).toHaveCount(0);
  await page.getByRole('link',{name:'Запросить новую ссылку'}).click();
  await expect(page.getByLabel('Почта', {exact:true})).toBeEditable();
  expect(new URL(page.url()).searchParams.get('next')).toBe('/me/history');
});
