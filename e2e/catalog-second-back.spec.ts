import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Каталог: после возврата из анкеты Назад отменяет неудачный поиск и возвращает выдачу', async ({
  page,
}) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Использует демо-анкеты');
  await page.goto('/teachers/?subject=Математика&intro=1&sort=price_asc');
  const main = page.getByRole('main');
  const search = main.getByRole('searchbox');
  const card = main.locator('a[data-tutor-id]').first();
  const url = page.url();
  await expect(card).toBeVisible();
  const id = await card.getAttribute('data-tutor-id');
  await card.press('Enter');
  await expect(page.locator('#tutor-name')).toBeVisible();
  await page.goBack();
  await expect(card).toBeFocused();
  await search.fill('НесуществующийПредмет444');
  await search.press('Enter');
  const empty = main.getByText('Репетиторы не найдены');
  await expect(empty).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(card).toHaveAttribute('data-tutor-id', id!);
  await expect(card).toBeVisible();
  await expect(
    main.getByRole('button', { name: /^Убрать фильтр:/ }),
  ).toHaveCount(2);
  await expect(
    main.getByRole('button', { name: 'Сортировка: Сначала дешевле' }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.goForward();
  await expect(empty).toBeVisible();
  await page.goBack();
  await expect(card).toHaveAttribute('data-tutor-id', id!);
  await expect(card).toBeVisible();
});
