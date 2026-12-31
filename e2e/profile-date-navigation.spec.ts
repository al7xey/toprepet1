import { expect, test } from '@playwright/test';
import { expectProfileScheduleOpen } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('узкий календарь: поздние даты открываются одной кнопкой без отмены выбора', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'Сенсорный браузер на ширине 320');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await page.goto('/teachers/');
  await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).tap();
  const schedule = page.getByRole('region', { name: 'Расписание занятий' });
  await expectProfileScheduleOpen(page);
  await page.getByRole('button', { name: 'Скрыть расписание', exact: true }).tap();
  await expect(schedule).toBeHidden();
  await page.getByRole('button', { name: 'Расписание', exact: true }).tap();
  const tablist = schedule.getByRole('tablist', { name: 'День' });
  const dates = tablist.getByRole('tab');
  const firstSlot = schedule.getByRole('tabpanel').getByRole('button').first();
  // Check before tap(): Playwright would otherwise scroll an invisible slot
  // automatically, concealing the mobile disclosure defect.
  await expect(firstSlot).toBeInViewport({ ratio: 1 });
  const point = await firstSlot.boundingBox();
  expect(await firstSlot.evaluate((el, box) => el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)), point!)).toBe(true);
  await firstSlot.tap();
  await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');
  await expect(dates.nth(5)).not.toBeInViewport();
  const next = schedule.getByRole('button', { name: 'Следующие даты', exact: true });
  const prev = schedule.getByRole('button', { name: 'Предыдущие даты', exact: true });
  await expect(prev).toBeDisabled();
  const target = await next.boundingBox();
  expect(target?.width).toBeGreaterThanOrEqual(44);
  expect(target?.height).toBeGreaterThanOrEqual(44);
  const scrollY = await page.evaluate(() => window.scrollY);
  await next.tap();
  await expect(dates.nth(5)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await expect(dates.first()).toHaveAttribute('aria-selected', 'true');
  await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');

  await prev.tap();
  await expect(dates.first()).toBeInViewport({ ratio: 1 });
  await expect(prev).toBeDisabled();
  await next.tap();
  await dates.nth(5).tap();
  await expect(dates.nth(5)).toHaveAttribute('aria-selected', 'true');
  await expect(schedule.getByRole('tabpanel').getByRole('button', { pressed: true })).toHaveCount(0);

  await page.setViewportSize({ width: 1024, height: 768 });
  // The wide viewport keeps the same calendar strip rather than stretching each date.
  await expect(dates.nth(5)).toHaveAttribute('aria-selected', 'true');
  await expect(next).toBeVisible();
  expect(await dates.nth(5).evaluate(node => (node as HTMLElement).offsetWidth)).toBe(52);
});
