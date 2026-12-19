import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('ученик проверяет ответы из разбора и видит свой последний результат в профиле', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Войти', exact: true }).filter({ visible: true }).first().click();
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/me/);
  await page.locator('a[href="/learn"]:visible, a[href="/learn/"]:visible').first().click();
  const topic = page.locator('a[href*="/learn/math/percent"]').first();
  const title = (await topic.innerText()).trim();
  await topic.focus();
  await page.keyboard.press('Enter');
  await page.getByText('130', { exact: true }).click();
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  await expect(page.getByText('Верных ответов: 0 из 1')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Результаты в профиле' })).toBeVisible({ timeout: 5000 });
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  const results = page.getByRole('region', { name: 'Результаты тестов' });
  await expect(results).toContainText(title.trim());
  await expect(results).toContainText('0 из 1');
  await page.reload();
  await expect(results).toContainText('0 из 1');
  await expectNoHorizontalScroll(page);

  await page.locator('a[href="/learn"]:visible, a[href="/learn/"]:visible').first().click();
  await topic.click();
  await page.getByText('30', { exact: true }).click();
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  await expect(results).toContainText('1 из 1');
  await expect(results.getByText(title.trim(), { exact: true })).toHaveCount(1);
});

test('недоступная запись результата оставляет оценку и позволяет сохранить её повторно', async ({ page }) => {
  test.skip(!process.env.E2E_API_URL, 'Проверяется сбой HTTP, не браузерное хранилище демо.');
  await page.goto('/login');
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/me/);
  await page.route('**/me/study-results/math/percent', (route) => route.abort(), { times: 1 });
  await page.goto('/learn/math/percent');
  await page.getByText('30', { exact: true }).click();
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Результат не сохранён' })).toBeVisible();
  await expect(page.getByText('Верных ответов: 1 из 1')).toBeVisible();
  await page.getByRole('button', { name: 'Сохранить результат' }).click();
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  await expect(page.getByRole('region', { name: 'Результаты тестов' })).toContainText('1 из 1');
});
