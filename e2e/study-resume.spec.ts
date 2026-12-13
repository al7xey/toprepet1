import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('TRD-326/328/330: возврат из каталога сохраняет результат только в своей теме', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  const score = page.locator('.p-study-score');
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  const selected = page.locator('.p-study-practice input:checked');
  await page.getByText('130', { exact: true }).click();
  await check.click();
  await expect(score).toHaveText('Верных ответов: 0 из 1');
  await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
  await expect(page.getByText('Анна Соколова').first()).toBeVisible();
  expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
  await page.goBack();
  await expect(score).toHaveText('Верных ответов: 0 из 1');
  await expect(page.getByText(/Правильный ответ: 30/)).toBeVisible();
  await expect(page.getByRole('radio', { name: '130', exact: true })).toBeChecked();
  await expectNoHorizontalScroll(page);

  await page.getByText('30', { exact: true }).click();
  await expect(check).toBeEnabled();
  await expect(page.getByText(/Правильный ответ:/)).toHaveCount(0);
  await check.click();
  await expect(score).toHaveText('Верных ответов: 1 из 1');
  await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  await page.getByRole('link', { name: 'Линейные уравнения' }).click();
  await expect(check).toBeDisabled();
  await expect(selected).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Линейные уравнения' })).toBeVisible();
  await page.goBack();
  await expect(score).toHaveText('Верных ответов: 1 из 1');
  await page.goForward();
  await page.getByRole('link', { name: 'Проценты от числа' }).click();
  await expect(check).toBeDisabled();
  await expect(selected).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('TRD-327: обновление страницы сохраняет выбор, но не отменяет сброс попытки', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /hydrat|react error/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/learn/math/percent/');
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  const selected = page.locator('.p-study-practice input:checked');
  await page.getByText('30', { exact: true }).click();
  await expect(check).toBeEnabled();
  const api = process.env.E2E_API_URL;
  if (api) {
    await page.route(api + '/learn/math/percent', (route) => route.abort(), { times: 1 });
  }
  await page.reload();
  if (api) {
    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    await expect(retry).toBeVisible();
    await expect(selected).toHaveCount(0);
    await retry.click();
  }
  await expect(page.getByRole('radio', { name: '30', exact: true })).toBeChecked();
  await check.click();
  await expect(page.locator('.p-study-score')).toHaveText('Верных ответов: 1 из 1');
  await page.reload();
  await expect(page.locator('.p-study-score')).toHaveText('Верных ответов: 1 из 1');
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await expect(check).toBeDisabled();
  await page.reload();
  await expect(check).toBeDisabled();
  await expect(selected).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  expect(errors).toEqual([]);
});
