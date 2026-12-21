import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('фильтры: выключенное действие визуально не выглядит как активное', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
  const from = dialog.getByLabel('От, ₽', { exact: true });
  const to = dialog.getByLabel('До, ₽', { exact: true });
  await expect(to).toHaveValue('2200');
  await from.fill('2100');
  await to.fill('999');
  const apply = dialog.getByRole('button', { name: 'Применить', exact: true });
  await expect(apply).toBeDisabled();
  await expect(apply, 'для недоступной кнопки не используется активный градиент').toHaveCSS('background-image', 'none');
  const disabledColor = await apply.evaluate(element => getComputedStyle(element).color);

  await to.fill('2200');
  await expect(apply).toBeEnabled();
  await expect(apply).toHaveCSS('background-image', /linear-gradient/);
  await expect(apply).not.toHaveCSS('color', disabledColor);
});
