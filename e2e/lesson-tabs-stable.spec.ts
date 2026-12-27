import { test, expect } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

for (const role of ['student', 'tutor'] as const) {
  test(role + ' — переключение занятий не меняет координаты подписей', async ({page}) => {
    await login(page, role);
    const base = role === 'student' ? '/me' : '/tutor';
    await page.goto(base + '/lessons');
    const tabs = page.getByRole('tab', {name: /Предстоящие|Прошедшие/});
    await expect(tabs).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    const measure = () => tabs.evaluateAll(items => items.map(item => {
      const {x,y,width,height} = item.getBoundingClientRect();
      return [x,y,width,height];
    }));
    const before = await measure();
    for (const index of [1,0]) {
      await tabs.nth(index).click();
      await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true');
      expect(await measure()).toEqual(before);
      await expectNoHorizontalScroll(page);
    }
    await page.goto(base + '/account');
    await expect(page.locator('.trk-profile-identity')).toBeVisible();
    await expect(page.locator('.account-shortcuts')).toHaveCount(0);
    const group = page.locator('.account-group').first();
    await group.locator('.trk-navrow').first().focus();
    await expect(group.locator('.lg-glide-lens')).toHaveCSS('opacity','1');
    await expectNoHorizontalScroll(page);
  });
}
