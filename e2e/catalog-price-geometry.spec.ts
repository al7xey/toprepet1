import { expect, test } from '@playwright/test';

test('ценовые поля используют большой радиус и один край во всех состояниях', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Цена', exact: true });
  const from = panel.getByLabel('От, ₽', { exact: true });
  const to = panel.getByLabel('До, ₽', { exact: true });
  await expect(to).toHaveValue('2200');
  const label = to.locator('..');
  const edge = async (size: number) => {
    const read = (property: 'outlineWidth' | 'outlineOffset') =>
      label.evaluate((node, key) => Number.parseFloat(getComputedStyle(node)[key]), property);
    // Browser pixel snapping differs at the public site's 112% desktop scale.
    await expect.poll(() => read('outlineWidth')).toBeCloseTo(size, 0);
    await expect.poll(() => read('outlineOffset')).toBeCloseTo(-size, 0);
  };
  await edge(1);

  await from.fill('2100');
  await page.keyboard.press('Tab');
  await expect(to).toBeFocused();
  await edge(2);
  const focusColor = await label.evaluate(element => getComputedStyle(element).outlineColor);
  const fieldsRadius = await label.evaluate(element => {
    const style = getComputedStyle(element);
    return { actual: style.borderTopLeftRadius, token: style.getPropertyValue('--field-radius').trim() };
  });
  expect(fieldsRadius.actual).toBe(fieldsRadius.token);
  expect(Number.parseFloat(fieldsRadius.actual)).toBeGreaterThanOrEqual(22);

  await to.fill('999');
  await expect(to).toHaveAttribute('aria-invalid', 'true');
  await edge(2);
  await expect(label).not.toHaveCSS('outline-color', focusColor);
  await expect(label).toHaveCSS('border-top-width', '0px');
  await expect(label).toHaveCSS('box-shadow', 'none');
  await expect(to).toHaveCSS('outline-style', 'none');

  await page.keyboard.press('Shift+Tab');
  await expect(from).toBeFocused();
  await edge(1);
});
