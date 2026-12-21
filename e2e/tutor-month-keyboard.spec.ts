import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const [width, height] of [[1440, 900], [390, 844], [1280, 600]] as const) {
  test(`один Tab на месячный календарь, стрелки перемещают только фокус, ${width}×${height}`, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Изолированное локальное демо расписания');
    const phone = width === 390;
    const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      const origin = new URL(baseURL!).origin;
      await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
      await page.clock.setFixedTime(new Date('2029-01-01T10:00:00Z'));
      await login(page, 'tutor');
      await page.goto('/tutor/schedule');
      const dates = page.getByRole('tab', { name: 'Даты', exact: true });
      const openDates = () => dates.press('Enter');
      await openDates();
      const grid = page.getByRole('region', { name: 'Январь 2029', exact: true });
      const panel = page.locator('.ms-day-panel');
      const nextMonth = page.getByRole('button', { name: 'Следующий месяц', exact: true });
      const day = (n: number) => grid.locator(`button[data-choice="2029-01-${String(n).padStart(2, '0')}"]`);
      const tabbable = grid.locator('button[data-choice][tabindex="0"]');
      const pressed = grid.locator('button[data-choice][aria-pressed="true"]');
      const visibleFocus = async (control: Locator) => {
        await expect(control).toBeFocused();
        await expect(control).toHaveCSS('outline-style', 'solid');
        await expect(control).toBeInViewport({ ratio: .98 });
      };
      const shot = async (state: string) => {
        if (process.env.TOPREPET_MONTH_KEYBOARD_PROOF) {
          await page.screenshot({ path: `${process.env.TOPREPET_MONTH_KEYBOARD_PROOF}-${width}x${height}-${state}.png`, animations: 'disabled' });
        }
      };
      await expect(grid).toHaveAccessibleDescription('Стрелки перемещают фокус по датам. Enter или пробел выбирают день.');
      expect(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(/ +/).length)).toBe(7);
      await expect(tabbable).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(nextMonth).toBeFocused();
      await page.keyboard.press('Tab');
      await visibleFocus(day(1));
      await expect(day(1)).toHaveAttribute('tabindex', '0');
      await expect(pressed).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(pressed).toHaveAttribute('data-choice', '2029-01-01');
      await expect(panel.getByRole('heading', { name: /1 января/ })).toBeVisible();
      await shot('first-focus');

      const move = async (key: string, to: number) => {
        await page.keyboard.press(key);
        await visibleFocus(day(to));
        await expect(day(to)).toHaveAttribute('tabindex', '0');
        await expect(day(to)).toHaveAttribute('data-roving-focus', '');
        await expect(tabbable).toHaveCount(1);
      };
      await move('ArrowDown', 8);
      await move('ArrowRight', 9);
      await expect(pressed).toHaveAttribute('data-choice', '2029-01-01');
      await shot('before-arrows');
      await move('ArrowDown', 16);
      await expect(pressed).toHaveAttribute('data-choice', '2029-01-01');
      await expect(panel.getByRole('heading', { name: /1 января/ })).toBeVisible();
      await shot('after-arrow-down');
      // Tab leaves the grid from an unselected day without changing the open panel.
      const normal = panel.getByRole('button', { name: 'Как обычно', exact: true });
      await page.keyboard.press('Tab');
      await expect(normal).toBeFocused();
      await expect(day(16)).not.toHaveAttribute('data-roving-focus');
      await shot('panel-focus');
      await page.keyboard.press('Shift+Tab');
      await visibleFocus(day(16));

      await move('ArrowUp', 9);
      await move('ArrowLeft', 8);
      await move('End', 14);
      await move('Home', 8);
      await expect(pressed).toHaveAttribute('data-choice', '2029-01-01');
      await page.evaluate(() => {
        window.addEventListener('keydown', event => {
          document.documentElement.dataset.monthEscapePrevented = String(event.defaultPrevented);
        }, { once: true });
      });
      await page.keyboard.press('Escape');
      await expect(page.locator('html')).toHaveAttribute('data-month-escape-prevented', 'false');
      await expect(day(8)).toBeFocused();
      await page.keyboard.press('Space');
      await expect(pressed).toHaveAttribute('data-choice', '2029-01-08');
      await expect(panel.getByRole('heading', { name: /8 января/ })).toBeVisible();
      await nextMonth.press('Enter');
      const feb = page.getByRole('region', { name: 'Февраль 2029', exact: true });
      await expect(feb).toBeVisible();
      await expect(feb.locator('[aria-pressed=true]')).toHaveCount(0);
      await expect(feb.locator('button[data-choice][tabindex="0"]')).toHaveCount(1);
      await page.keyboard.press('Tab');
      await visibleFocus(feb.locator('button[data-choice="2029-02-01"]'));
      await expectNoHorizontalScroll(page);
    } finally { await context.close(); }
  });
}

test('прошедшие даты не получают фокус через Tab, ArrowLeft и Home', async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Изолированное локальное демо расписания');
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2029-01-03T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Даты', exact: true }).press('Enter');
  const grid = page.getByRole('region', { name: 'Январь 2029', exact: true });
  const day = (n: number) => grid.locator(`button[data-choice="2029-01-${String(n).padStart(2, '0')}"]`);
  const tabbable = grid.locator('button[data-choice][tabindex="0"]');
  await expect(day(1)).toBeDisabled();
  await expect(day(2)).toBeDisabled();
  await expect(tabbable).toHaveCount(1);
  await expect(tabbable).toHaveAttribute('data-choice', '2029-01-03');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Следующий месяц', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  const visibleFocus = async () => {
    await expect(day(3)).toBeFocused();
    await expect(day(3)).toHaveCSS('outline-style', 'solid');
    await expect(day(3)).toBeInViewport({ ratio: .98 });
  };
  await visibleFocus();
  await page.keyboard.press('ArrowLeft');
  await visibleFocus();
  await page.keyboard.press('Home');
  await visibleFocus();
  await expect(grid.locator('button[data-choice][aria-pressed="true"]')).toHaveCount(0);
});
