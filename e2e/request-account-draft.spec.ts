import { randomUUID } from 'node:crypto';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('ученик начинает заявку после входа, обновляет страницу и публикует один раз', async ({ page, baseURL }, info) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(api) && (!local.test(api ?? '') || !local.test(baseURL ?? '')), 'Только локальный стенд');
  const posts: number[] = [];
  if (api && baseURL) {
    await page.route('**/*', (route) =>
      [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
    );
    // Отдельный ученик на каждую ширину: у одного аккаунта лимит в пять открытых заявок.
    const headers = { Origin: baseURL };
    const signup = await page.request.post(api + '/auth/signup', { headers, data: {
      termsVersion: SIGNUP_TERMS_VERSION, email: 'draft-' + randomUUID() + '@example.invalid',
      password: 'Browser-request-only-42!', name: 'Проверочный ученик', role: 'student',
    } });
    expect(signup.status()).toBe(201);
    const onboarding = await page.request.post(api + '/me/onboarding', { headers, data: {
      forWhom: 'Для себя', subjects: ['Математика'], goal: 'Экзамен',
    } });
    expect(onboarding.status()).toBe(200);
    page.on('response', (res) => {
      if (res.url() === api + '/requests' && res.request().method() === 'POST') posts.push(res.status());
    });
  } else {
    await login(page, 'student');
  }
  await page.goto('/me/requests/new');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const description = 'Нужно повторить дроби. Проверка: ' + info.project.name;
  const task = page.getByLabel('Описание задачи');
  const lower = page.getByLabel('От, ₽', { exact: true });
  const choices = ['Математика', '5–9 класс', 'Домашние задания'];
  for (const name of choices) await button(name).click();
  await button('Дальше').click();
  await button('Выходные').click();
  await lower.fill('1200');
  await task.fill(description);
  await page.reload();
  await expect(task).toHaveValue(description);
  await expect(button('Выходные')).toHaveAttribute('aria-pressed', 'true');
  await expect(lower).toHaveValue('1200');
  await expectNoHorizontalScroll(page);
  await button('Назад').click();
  for (const name of choices) await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
  await button('Дальше').click();
  await button('Опубликовать').click();
  await expect(page.getByRole('heading', { name: 'Ваша заявка' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(description, { exact: true })).toBeVisible();
  await page.locator('.trk-pagehead').getByRole('link', { name: 'Мои заявки' }).click();
  await page.getByRole('link', { name: 'Новая заявка', exact: true }).click();
  for (const name of choices) await expect(button(name)).toHaveAttribute('aria-pressed', 'false');
  await expectNoHorizontalScroll(page);
  if (api) {
    expect(posts).toEqual([201]);
    const saved = await page.request.get(api + '/me/requests');
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toEqual([expect.objectContaining({
      subjects: ['Математика'], level: '5–9 класс', goal: 'Домашние задания',
      schedule: ['Выходные'], budgetMin: 1200, description,
    })]);
  }
});
