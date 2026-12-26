import { expect, test } from '@playwright/test';
import { login } from './helpers';

const sizes = [
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
  { width: 320, height: 568 },
];

for (const viewport of sizes) {
  test(`Календарь ${viewport.width}px: одна геометрия в анкете и при записи`, async ({ page }, info) => {
    test.skip(!['desktop', 'webkit'].includes(info.project.name), 'Размер окна задан явно');
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    await page.goto('/teachers/');
    await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
    const profileCalendar = page.getByRole('region', { name: 'Расписание занятий' });
    const schedule = page.getByRole('button', { name: 'Расписание', exact: true });
    await schedule.click();
    await expect(profileCalendar).toBeVisible();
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
      expect(timeBox.height).toBeGreaterThanOrEqual(48);
      expect(timeBox.radius).toBe('999px');
      const tops = await row.getByRole('tab').evaluateAll(nodes => [...new Set(nodes.map(n => Math.round(n.getBoundingClientRect().top)))]);
      expect(tops).toHaveLength(1);
      const strip = await row.evaluate(node => ({ width: (node as HTMLElement).offsetWidth, host: node.parentElement!.clientWidth }));
      expect(Math.abs(strip.width - strip.host)).toBeLessThanOrEqual(1);
      expect(timeBox.width).toBeGreaterThanOrEqual((strip.width - 16) / 3 - 1);
      const initial = await row.evaluate(node => {
        const rail = node.getBoundingClientRect();
        const days = [...node.querySelectorAll<HTMLButtonElement>('.date')].map(button => button.getBoundingClientRect());
        const visible = days.filter(day => day.right > rail.left + .75 && day.left < rail.right - .75);
        return { rail: rail.right, visibleRight: visible.at(-1)?.right ?? 0, visible: visible.length, all: days.length };
      });
      if (initial.visible < initial.all) {
        expect(initial.visibleRight, 'последняя видимая дата целиком внутри полосы').toBeLessThanOrEqual(initial.rail + .75);
        expect(initial.rail - initial.visibleRight, 'до края остается только защитный отступ').toBeLessThanOrEqual(6);
      }
      const toolbar = container.locator('.trk-date-toolbar');
      const picker = row.locator('..');
      if(await toolbar.count()) {
        const rowBounds = await row.boundingBox(), toolbarBounds = await toolbar.boundingBox(), pickerBounds = await picker.boundingBox();
        expect(Math.abs(rowBounds!.width - toolbarBounds!.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(rowBounds!.width - pickerBounds!.width)).toBeLessThanOrEqual(1);
      }
      const next = container.getByRole('button', {name:'Следующие даты'});
      if(await next.count() && await next.getAttribute('aria-disabled') === 'false') {
        await next.click();
        await expect(container.getByRole('button', {name:'Предыдущие даты'})).toHaveAttribute('aria-disabled','false');
      }
      await day.press('End');
      const last = row.getByRole('tab').last();
      await expect(last).toHaveAttribute('aria-selected','true');
      await expect.poll(()=>last.evaluate(button=>{
        const date=button.getBoundingClientRect(), rail=button.parentElement!.getBoundingClientRect();
        return date.left >= rail.left - 1 && date.right <= rail.right + 1;
      })).toBe(true);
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
