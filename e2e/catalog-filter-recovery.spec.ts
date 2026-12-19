import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('поля цены связывают неверный диапазон с пояснением и снимают ошибку после исправления', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Цена', exact: true });
  const min = dialog.getByRole('spinbutton', { name: 'От, ₽' });
  const max = dialog.getByRole('spinbutton', { name: 'До, ₽' });
  await min.fill('1800');
  await max.fill('1200');
  for (const field of [min, max]) {
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(/не должна превышать/);
  }
  await max.fill('2000');
  for (const field of [min, max]) {
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    await expect(field).not.toHaveAttribute('aria-describedby', /.+/);
  }
});

test('при уменьшенном движении мобильный фильтр не перетаскивается', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Цена', exact: true });
  const drag = { bubbles: true, isPrimary: true, pointerId: 7, pointerType: 'touch', button: 0 };
  const title = dialog.getByRole('heading', { name: 'Цена' });
  await title.dispatchEvent('pointerdown', { ...drag, clientY: 400 });
  await title.dispatchEvent('pointermove', { ...drag, clientY: 500 });
  expect(await dialog.evaluate(e => e.style.translate)).toBe('');
  await title.dispatchEvent('pointerup', { ...drag, clientY: 500 });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Закрыть фильтры' }).click();
  await expect(dialog).toHaveCount(0);
});
