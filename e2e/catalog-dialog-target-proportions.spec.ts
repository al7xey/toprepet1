import { expect, test } from '@playwright/test';

test('вертикальные варианты сортировки равны минимальному размеру выбора', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: /^Сортировка:/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Сортировка' });
  const options = dialog.getByRole('tab');
  await expect(options).toHaveCount(3);
  for (const option of await options.all()) {
    const height = await option.evaluate(node => (node as HTMLElement).offsetHeight);
    expect(height).toBeGreaterThanOrEqual(44);
  }
  await dialog.getByRole('tab', { name: 'Дешевле' }).click();
  await expect(dialog.getByRole('tab', {name:'Дешевле'})).toHaveAttribute('aria-selected','true');
  await dialog.getByRole('button', {name:'Применить'}).click();
  await expect(page.getByRole('button', {name:'Сортировка: Сначала дешевле'})).toBeVisible();
});

test('кнопка всех предметов не крупнее заголовка блока', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  const all = dialog.getByRole('button', { name: 'Все предметы', exact: true });
  const metrics = await all.evaluate(node => ({
    height: (node as HTMLElement).offsetHeight,
    text: parseFloat(getComputedStyle(node).fontSize),
    heading: parseFloat(getComputedStyle(node.parentElement!.querySelector('b')!).fontSize),
    width: (node as HTMLElement).offsetWidth,
  }));
  expect(metrics.height).toBe(44);
  expect(metrics.text).toBeLessThanOrEqual(metrics.heading + .1);
  expect(metrics.width).toBeGreaterThan(metrics.height);
  await all.click();
  await expect(page.getByRole('dialog', { name: 'Предмет', exact: true }).getByRole('heading', { name: 'Предмет', exact: true })).toBeVisible();
});
