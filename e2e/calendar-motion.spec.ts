import { expect, test, type Locator } from '@playwright/test';
import { login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });
async function checkTarget(day: Locator) {
  const box = await day.evaluate((el) => {
    if (!(el instanceof HTMLButtonElement))
      throw new Error('Дата должна быть кнопкой');
    const { width, height } = el.getBoundingClientRect();
    return {
      width,
      height,
      stableWidth: el.offsetWidth,
      stableHeight: el.offsetHeight,
    };
  });
  expect(Math.abs(box.width - box.stableWidth)).toBeLessThan(1);
  expect(Math.abs(box.height - box.stableHeight)).toBeLessThan(1);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
}
for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe('Геометрия календаря: ' + reducedMotion, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
      await page.emulateMedia({ reducedMotion });
    });
    test('Анкета: при выборе дата сохраняет область нажатия', async ({
      page,
    }) => {
      await login(page, 'student');
      await page.goto('/teachers/ekaterina-morozova/');
      const dates = page.locator('.trk-slots .date');
      // Фиксируем первый кадр реальной анимации, пока она не успела завершиться.
      await page.addStyleTag({
        content: '.trk-slots .date {animation-play-state:paused!important}',
      });
      await dates.first().press('ArrowRight');
      const day = dates.nth(1);
      await expect(day).toHaveAttribute('aria-selected', 'true');
      await expect(day).toBeFocused();
      await checkTarget(day);
    });
    test('Расписание: выбранный день не сжимается', async ({ page }) => {
      await login(page, 'tutor');
      await page.goto('/tutor/schedule');
      await page.getByRole('tab', { name: 'Даты', exact: true }).click();
      await page.addStyleTag({
        content: '.trk-month-day {animation-play-state:paused!important}',
      });
      const day = page.getByRole('button', { name: /^16 января/ });
      await day.click();
      await expect(day).toHaveAttribute('aria-pressed', 'true');
      await checkTarget(day);
    });
  });
}
