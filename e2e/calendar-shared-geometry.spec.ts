import { expect, test } from '@playwright/test';
import { login } from './helpers';

const sizes = [
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
  { width: 320, height: 568 },
];

for (const viewport of sizes) {
  test(`Календарь ${viewport.width}px: одна геометрия в анкете и при записи`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Размер окна задан явно');
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    await page.goto('/teachers/');
    await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
    const profileCalendar = page.getByRole('region', { name: 'Расписание занятий' });
    await expect(profileCalendar).toBeVisible();
    const schedule = page.getByRole('button', { name: 'Расписание', exact: true });
    if (await schedule.isVisible()) await schedule.click();
    const geometry = async (container: typeof profileCalendar) => {
      const row = container.getByRole('tablist', { name: 'День' });
      const day = row.getByRole('tab', { selected: true });
      const times = container.getByRole('tabpanel');
      const time = times.getByRole('button').first();
      await expect(day).toBeVisible();
      await expect(time).toBeVisible();
      const shape = (item: typeof day) => item.evaluate(el => {
        const node = el as HTMLElement;
        return { width: node.offsetWidth, height: node.offsetHeight, radius: getComputedStyle(node).borderTopLeftRadius };
      });
      const dateBox = await shape(day);
      const timeBox = await shape(time);
      expect(dateBox.width).toBe(52);
      expect(dateBox.height).toBeGreaterThanOrEqual(72);
      expect(dateBox.radius).toBe('999px');
      expect(timeBox.width).toBeGreaterThanOrEqual(44);
      if (viewport.width < 761) expect(timeBox.width).toBeLessThanOrEqual(106);
      expect(timeBox.height).toBeGreaterThanOrEqual(48);
      expect(timeBox.radius).toBe('999px');
      const tops = await row.getByRole('tab').evaluateAll(nodes => [...new Set(nodes.map(n => Math.round(n.getBoundingClientRect().top)))]);
      expect(tops).toHaveLength(1);
      const strip = await row.evaluate(node => ({ width: (node as HTMLElement).offsetWidth, host: node.parentElement!.clientWidth }));
      if (viewport.width < 761) expect(strip.width).toBeLessThanOrEqual(340);
      else {
        expect(Math.abs(strip.width - strip.host)).toBeLessThanOrEqual(1);
        expect(timeBox.width).toBeGreaterThanOrEqual((strip.width - 16) / 3 - 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      return dateBox;
    };
    const fromProfile = await geometry(profileCalendar);
    const tutorId = new URL(page.url()).pathname.split('/').filter(Boolean).at(-1)!;
    await login(page, 'student');
    await page.goto(`/book/${tutorId}`);
    const bookingCalendar = page.locator('.trk-book-flow .trk-slots');
    await expect(bookingCalendar).toBeVisible({ timeout: 15_000 });
    const fromBooking = await geometry(bookingCalendar);
    expect(fromBooking).toEqual(fromProfile);
  });
}
