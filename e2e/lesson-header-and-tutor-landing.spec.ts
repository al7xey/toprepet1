import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.skip(Boolean(process.env.E2E_API_URL), 'Uses disposable demo fixtures');
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const role of ['student', 'tutor'] as const) {
  test(`lesson header keeps the back target on the left: ${role}`, async ({ page }) => {
    await login(page, role);
    const prefix = role === 'student' ? '/me' : '/tutor';
    // A long synthetic title exercises wrapping instead of relying on a single short label.
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const fixture = JSON.parse(localStorage.getItem(key) ?? '{}');
      const lesson = fixture.lessons.find((item: { id: string }) => item.id === 'l-1');
      if (!lesson) throw Error('Seed lesson is missing');
      lesson.subject = 'Английский язык для подготовки к международному экзамену';
      localStorage.setItem(key, JSON.stringify(fixture));
    });
    await page.goto(prefix + '/lessons/l-1');
    const heading = page.locator('.trk-lesson-heading');
    const back = heading.locator('.trk-back');
    await expect(heading.getByRole('heading', { name: /Английский язык для подготовки/ })).toBeVisible();
    await expect(heading.locator('time[data-lesson-start]')).toBeVisible();
    await expect(heading.locator('.trk-lesson-state')).toBeVisible();
    const geometry = await heading.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const back = node.querySelector('.trk-back')!.getBoundingClientRect();
      const title = node.querySelector('h1')!.getBoundingClientRect();
      const lead = node.querySelector('.lead')!.getBoundingClientRect();
      return { mobile: innerWidth <= 760, left: Math.abs(back.left - rect.left), aligned: Math.abs(back.top - title.top), clear: title.left >= back.right - 1, center: Math.abs((title.left+title.right-rect.left-rect.right)/2), meta: lead.top - title.bottom };
    });
    expect(geometry.left).toBeLessThan(2);
    expect(geometry.clear).toBe(true);
    expect(geometry.meta).toBeGreaterThanOrEqual(0);
    if (geometry.mobile) {
      expect(geometry.aligned).toBeLessThan(2);
      expect(geometry.center).toBeLessThan(2);
    }
    await expectNoHorizontalScroll(page);
    await back.click();
    await expect(page).toHaveURL(new RegExp(prefix + '/lessons(?:[/?]|$)'));
  });
}

test('tutor landing retains a readable introduction and a working registration link', async ({ page }) => {
  await page.goto('/for-repetitor');
  const header = page.locator('main > .trk-pagehead');
  await expect(header.getByRole('heading', { name: 'Разместите анкету репетитора' })).toBeVisible();
  const cta = header.getByRole('link', { name: 'Создать анкету' });
  await expect(cta).toBeVisible();
  await expect(cta).toHaveCount(1);
  const rects = await header.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const title = node.querySelector('h1')!.getBoundingClientRect();
    const lead = node.querySelector('.lead')!.getBoundingClientRect();
    const button = node.querySelector('.trk-pagehead-actions a')!.getBoundingClientRect();
    return { mobile: innerWidth <= 390, widthRatio: title.width/rect.width, actionBelow: button.top >= lead.bottom - 1 };
  });
  if (rects.mobile) {
    expect(rects.widthRatio).toBeGreaterThan(.95);
    expect(rects.actionBelow).toBe(true);
  }
  await expectNoHorizontalScroll(page);
  await cta.click();
  await expect(page).toHaveURL(/\/signup\?role=tutor/);
});
