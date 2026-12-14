import { test, expect } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('FAQ: открытый ответ отличается от закрытого и при уменьшении движения', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/help/');
  const summary = page.locator('.faq summary').first();
  const icon = summary.locator('.i');
  const tilt = () =>
    icon.evaluate((el) =>
      Math.abs(new DOMMatrix(getComputedStyle(el).transform).b),
    );
  await summary.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.faq details[open] p')).toBeVisible();
  // Поворот «+» на 180° визуально не меняет значок. Нужен «×», без перехода.
  expect(await tilt()).toBeCloseTo(Math.SQRT1_2);
  await expect(icon).toHaveCSS('transition-duration', '0s');
  await expect(summary).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Space');
  await expect(page.locator('.faq details[open]')).toHaveCount(0);
  expect(await tilt()).toBeCloseTo(0);
});
