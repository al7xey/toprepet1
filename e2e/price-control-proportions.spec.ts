import { expect, test } from '@playwright/test';

// Native values stay at least 16 CSS px to avoid focus zoom; placeholder text is secondary.
test('подсказка бюджета не выглядит как сумма, а поле сохраняет высоту соседних кнопок', async ({ page, browserName }) => {
  await page.goto('/me/requests/new');
  const upper = page.getByRole('spinbutton', { name: 'До, ₽', exact: true });
  await expect(upper).toHaveAttribute('placeholder', 'Без лимита');
  const geometry = await upper.evaluate(input => {
    const value = getComputedStyle(input);
    const hint = getComputedStyle(input, '::placeholder');
    return {
      valueSize: parseFloat(value.fontSize), hintSize: parseFloat(hint.fontSize),
      valueWeight: Number(value.fontWeight), hintWeight: Number(hint.fontWeight),
      height: input.parentElement!.offsetHeight,
    };
  });
  expect(geometry.valueSize).toBeGreaterThanOrEqual(16);
  // WebKit exposes the host input metrics for ::placeholder even when the rendered
  // glyphs are smaller. That engine's hint is checked from paired screenshots.
  if (browserName !== 'webkit') {
    expect(geometry.hintSize).toBeLessThan(geometry.valueSize);
    expect(geometry.hintWeight).toBeLessThan(geometry.valueWeight);
  }
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  const optionHeight = await page.getByRole('button', { name: 'Выходные', exact: true }).evaluate(button => (button as HTMLButtonElement).offsetHeight);
  expect(geometry.height).toBe(optionHeight);
});

test('быстрые диапазоны цены не мельче полей и не получают двойной вертикальный отступ', async ({ page }) => {
  await page.goto('/teachers/');
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Цена', exact: true });
  const preset = panel.getByRole('button', { name: 'До 1 000 ₽', exact: true });
  const target = await preset.evaluate(button => (button as HTMLButtonElement).offsetHeight);
  expect(target).toBeGreaterThanOrEqual(44);
  const upper = panel.getByLabel('До, ₽', { exact: true });
  expect(await upper.evaluate(input => input.parentElement!.offsetHeight)).toBe(target);
  await preset.click();
  await expect(upper).toHaveValue('1000');
  await expect(preset).toHaveAttribute('aria-pressed', 'true');
});
