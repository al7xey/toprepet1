import { expect, test } from '@playwright/test';

test('гость: выбор темы, проверка, повтор, прямая ссылка, каталог', async ({
  page,
}) => {
  await page.route('**/assistant/**', (route) => route.abort());
  await page.goto('/learn/');
  await page.getByLabel('Предмет', { exact: true }).selectOption('Математика');
  await page.getByRole('link', { name: 'Проценты от числа' }).click();
  await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Проценты от числа' }),
  ).toBeVisible();
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  await expect(check).toBeDisabled();
  await page.getByText('130', { exact: true }).click();
  await check.click();
  await expect(page.getByText(/Правильный ответ: 30/)).toBeVisible();
  await expect(page.getByText('Верных ответов: 0 из 1')).toBeVisible();
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await page.getByText('30', { exact: true }).click();
  await check.click();
  await expect(page.getByText('Верных ответов: 1 из 1')).toBeVisible();
  await expect(page.getByText(/Верно! Один процент/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get('subject'))
    .toBe('Математика');
  await expect(page.getByText(/Анна Соколова/).first()).toBeVisible();
});

test('устаревшая ссылка ведёт к списку тем', async ({ page }) => {
  await page.goto('/learn/math/missing/');
  await expect(
    page.getByRole('heading', { name: 'Разбор не найден' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Все темы' }).click();
  await expect(
    page.getByRole('link', { name: 'Проценты от числа' }),
  ).toBeVisible();
});

test('стенд: ссылка из разбора открывает анкету', async ({ page }) => {
  test.skip(
    !process.env.E2E_API_URL,
    'Проверка ссылки на анкету требует тестового Django',
  );
  await page.goto('/learn/math/percent/');
  await page.getByRole('link', { name: 'К тестовой анкете' }).click();
  await expect(page).toHaveURL(/\/teachers\/anna-sokolova\/?$/);
  await expect(page.getByText('Анна Соколова').first()).toBeVisible();
});
