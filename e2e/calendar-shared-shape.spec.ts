import { expect, test } from '@playwright/test';

test('общие даты и часы скруглены и показывают один контур вместо двух', async ({ page }, info) => {
  if (info.project.name === 'phone') await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await page.goto('/teachers/');
  await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
  const schedule = page.getByRole('region', { name: 'Расписание занятий' });
  const jump = page.getByRole('button', { name: 'Расписание', exact: true });
  await expect(schedule).toBeVisible();
  if (await jump.isVisible()) await jump.click();
  const date = schedule.getByRole('tab', { selected: true });
  const hour = schedule.getByRole('tabpanel').getByRole('button').first();
  await hour.click();
  await expect(hour).toHaveAttribute('aria-pressed', 'true');
  for (const control of [date, hour]) {
    const paint = await control.evaluate(element => {
      const css = getComputedStyle(element);
      return {
        radius: Number.parseFloat(css.borderTopLeftRadius),
        border: Number.parseFloat(css.borderTopWidth),
        outline: css.outlineStyle,
        rings: (css.boxShadow.match(/inset/g) ?? []).length,
      };
    });
    expect(paint.radius).toBeGreaterThanOrEqual(28);
    expect(paint.border).toBe(0);
    expect(paint.outline).toBe('none');
    expect(paint.rings).toBe(1);
  }
  await page.keyboard.press('Shift+Tab');
  await date.press('Home');
  await expect(date).toBeFocused();
  await expect(date).toHaveCSS('outline-style', 'solid');
  await expect(date).toHaveCSS('box-shadow', 'none');
});
