import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TRD-109/120: исправив опечатку, можно убрать ограничение без повторной подсказки', async ({
  page,
}, testInfo) => {
  const subject = 'Английский язык';
  const typo = 'Англиский язык';
  const params = new URLSearchParams({
    query: typo,
    subject: 'Обществознание',
    sort: 'price_asc',
  });
  await page.goto('/teachers/?' + params);
  const main = page.getByRole('main');
  const search = main.getByRole('searchbox');
  const suggestion = main.getByRole('button', {
    name: 'Исправить поиск',
  });
  await expect(suggestion).toBeVisible();
  await expect(main.getByText('Возможно, вы искали «' + subject + '».')).toBeVisible();
  expect(await suggestion.evaluate(button => {
    const range = document.createRange(); range.selectNodeContents(button);
    return new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top))).size;
  })).toBe(1);
  await expect(search).toHaveValue(typo);
  await expectNoHorizontalScroll(page);
  if (testInfo.project.use.hasTouch) await suggestion.tap();
  else await suggestion.press('Enter');
  await expect(search).toHaveValue(subject);
  const hint = main.getByText('Уберите одно из условий или сбросьте фильтры.');
  await expect(hint).toBeVisible();
  await expect(suggestion).toHaveCount(0);
  const applied = page.url();
  await page.reload();
  await expect(hint).toBeVisible();
  await expect(search).toHaveValue(subject);
  const filters = main.getByRole('button', { name: 'Фильтры', exact: true });
  await filters.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  const selected = dialog.getByRole('button', { name: 'Обществознание' });
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await selected.press('Enter');
  await expect(selected).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(filters).toBeFocused();
  await expect(page).toHaveURL(applied);
  await expect(hint).toBeVisible();
  const reset = main.getByRole('button', { name: 'Сбросить фильтры' });
  if (testInfo.project.use.hasTouch) await reset.tap();
  else await reset.press('Enter');
  await expect(main.locator('a[data-tutor-id]').first()).toBeVisible();
  await expect(search).toHaveValue(subject);
  const restored = new URL(page.url()).searchParams;
  expect(restored.has('subject')).toBe(false);
  expect(restored.get('sort')).toBe('price_asc');
  expect(restored.get('query')).toBe(subject);
  await expectNoHorizontalScroll(page);
});

test('Пустой каталог предлагает одно основное действие и сохраняет сортировку', async ({ page }) => {
  const panel = page.locator('main .trk-empty');
  for (const [query, primary, result] of [
    ['Англиский язык', 'Исправить поиск', 'Английский язык'],
    ['zzzzqqq', 'Очистить поиск', ''],
  ]) {
    await page.goto('/teachers/?' + new URLSearchParams({ query, sort: 'price_asc' }));
    await expect(panel.locator('.btn-primary')).toHaveText([primary]);
    await panel.getByRole('button', { name: primary, exact: true }).press('Enter');
    await expect(page.getByRole('searchbox')).toHaveValue(result);
    await expect(page.locator('main a[data-tutor-id]').first()).toBeVisible();
    expect(new URL(page.url()).searchParams.get('sort')).toBe('price_asc');
  }
});
