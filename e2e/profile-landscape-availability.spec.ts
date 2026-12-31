import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

test('короткое горизонтальное окно: «Расписание» сразу показывает доступное время', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Размер окна задан явно');
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await page.goto('/teachers/');
  await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).tap();
  const schedule = page.getByRole('region', { name: 'Расписание занятий' });
  await expect(schedule).toBeVisible();
  await page.getByRole('button', { name: 'Скрыть расписание', exact: true }).tap();
  await expect(schedule).toHaveCount(0);
  await page.getByRole('button', { name: 'Расписание', exact: true }).tap();
  const firstSlot = schedule.getByRole('tabpanel').getByRole('button').first();
  await expect(firstSlot).toBeVisible();

  // Playwright's tap() would scroll a hidden slot into view automatically.
  // Check real hit targets before making a physical tap at the visible coordinates.
  const touch = await firstSlot.evaluate(element => {
    const { left, top, width, height, bottom } = element.getBoundingClientRect();
    const x = left + width / 2;
    return {
      x, y: top + height / 2,
      hit: [top + 2, bottom - 2].every(py => element.contains(document.elementFromPoint(x, py))),
    };
  });
  const title = schedule.getByRole('heading', { name: 'Свободное время' });
  const titleClear = await title.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.left + 5, rect.top + rect.height / 2));
  });
  expect(titleClear, 'название открытого календаря не уходит под шапку').toBe(true);
  if (process.env.TOPREPET_PUBLIC_CAPTURE) await page.screenshot({path: process.env.TOPREPET_PUBLIC_CAPTURE + '-open-schedule.png', animations: 'disabled'});
  expect(touch.hit, 'кнопка времени целиком нажимается после перехода к расписанию').toBe(true);
  await page.touchscreen.tap(touch.x, touch.y);
  await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');
  const days = schedule.getByRole('tablist', { name: 'День' });
  const next = schedule.getByRole('button', { name: 'Следующие даты' });
  const overflows = await days.evaluate(el => el.scrollWidth > el.clientWidth + 1);
  if (overflows) {
    await expect(next).toBeVisible();
    await expect(next).toBeEnabled();
  } else {
    await expect(next).toHaveCount(0);
    const allFit = await days.getByRole('tab').evaluateAll(tabs => {
      const strip = tabs[0].parentElement!.getBoundingClientRect();
      return tabs.every(tab => {
        const rect = tab.getBoundingClientRect();
        return rect.left >= strip.left - 1 && rect.right <= strip.right + 1;
      });
    });
    expect(allFit, 'Когда стрелок нет, все даты действительно помещаются').toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844);
});
