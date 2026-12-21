import { expect, test } from '@playwright/test';

test('выбранный предмет в фильтре имеет один различимый край при Tab', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Предмет', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Предмет', exact: true });
  const choice = panel.getByRole('button', { name: 'Английский язык', exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await expect(choice).not.toBeFocused();
  const edge = async (size: number) => {
    const read = (property: 'outlineWidth' | 'outlineOffset') =>
      choice.evaluate((node, key) => Number.parseFloat(getComputedStyle(node)[key]), property);
    await expect.poll(() => read('outlineWidth')).toBeCloseTo(size, 0);
    await expect.poll(() => read('outlineOffset')).toBeCloseTo(-size, 0);
  };
  await edge(2);
  await expect(choice).toHaveCSS('box-shadow', 'none');
  const selectedColor = await choice.evaluate(element => getComputedStyle(element).outlineColor);

  await page.keyboard.press('Shift+Tab');
  await expect(choice).toBeFocused();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await edge(3);
  await expect(choice).not.toHaveCSS('outline-color', selectedColor);
  await expect(choice).toHaveCSS('box-shadow', 'none');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await choice.hover();
    await expect(choice).toBeFocused();
    await expect(choice).toHaveCSS('box-shadow', 'none');
    await edge(3);
  }
});
