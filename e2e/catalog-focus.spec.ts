import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Каталог: после Назад и Вперёд снятие условий не теряет фокус и сортировку', async ({
  page,
}) => {
  await page.goto('/teachers/?subject=Математика&intro=1&sort=price_asc');
  const main = page.getByRole('main');
  const search = main.getByRole('searchbox');
  const typo = 'НесуществующийПредмет444';
  await search.fill(typo);
  await search.press('Enter');
  const reset = main.getByRole('button', { name: 'Сбросить фильтры' });
  await expect(main.getByText('Репетиторы не найдены')).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue('');
  await page.goForward();
  await expect(search).toHaveValue(typo);
  await expect(reset).toBeVisible();
  const chips = main.getByRole('button', { name: /^Убрать фильтр:/ });
  await expect(chips).toHaveCount(2);
  await chips.first().press('Enter');
  await expect(chips).toHaveCount(1);
  await expect(chips).toBeFocused();
  await chips.press('Enter');
  await expect(chips).toHaveCount(0);
  await expect(
    main.getByRole('button', { name: 'Фильтры', exact: true }),
  ).toBeFocused();
  await main.getByRole('button', { name: 'Очистить поиск' }).press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(main.locator('a[data-tutor-id]').first()).toBeVisible();
  expect(new URL(page.url()).search).toBe('?sort=price_asc');
  await expectNoHorizontalScroll(page);
});

test('Пустой каталог: сброс с клавиатуры возвращает фильтры, мышь не открывает ввод', async ({
  page,
}) => {
  await page.goto(
    '/teachers/?query=НесуществующийПредмет444&subject=Математика&sort=price_desc',
  );
  const main = page.getByRole('main');
  const search = main.getByRole('searchbox');
  await expect(main.getByText('Репетиторы не найдены')).toBeVisible();
  await main.getByRole('button', { name: 'Сбросить фильтры' }).press('Enter');
  await expect(
    main.getByRole('button', { name: 'Фильтры', exact: true }),
  ).toBeFocused();
  await expect(search).toHaveValue('НесуществующийПредмет444');
  await main.getByRole('button', { name: 'Очистить поиск' }).click();
  await expect(main.locator('a[data-tutor-id]').first()).toBeVisible();
  await expect(search).not.toBeFocused();
  expect(new URL(page.url()).search).toBe('?sort=price_desc');
});

test('Каталог: после Enter и очистки с клавиатуры можно сразу продолжать ввод', async ({ page }) => {
  await page.goto('/teachers/?subject=Математика&sort=price_asc');
  const main = page.getByRole('main');
  const search = main.getByRole('searchbox');
  await search.fill('Матема');
  await search.press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.get('query')).toBe('Матема');
  await page.keyboard.insertText('тика');
  await expect(search).toHaveValue('Математика');
  await expect(search).toBeFocused();
  await search.press('Tab');
  const clear = main.getByRole('button', { name: 'Очистить', exact: true });
  await expect(clear).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport({ ratio: 1 });
  await page.keyboard.insertText('Алгебра');
  await expect(search).toHaveValue('Алгебра');
  await clear.press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  const params = new URL(page.url()).searchParams;
  expect(params.has('query')).toBe(false);
  expect(params.get('subject')).toBe('Математика');
  expect(params.get('sort')).toBe('price_asc');
  await expectNoHorizontalScroll(page);
});
