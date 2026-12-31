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

test('боковая линза не летит вверх при выходе из меню', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop', 'Боковое меню только на десктопе');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await login(page, 'student');
  await page.goto('/me/account');
  const pill = page.locator('.trk-side-pill');
  const last = page.locator('.trk-sidebar-link').last();
  await last.hover();
  await expect(pill).toBeVisible();
  await page.locator('main h1').hover();
  expect(await pill.isVisible()).toBe(false);
  await page.goto('/me/lessons');
  const active = page.locator('.trk-sidebar-link[aria-current="page"]');
  await expect(active).toBeVisible();
  await page.locator('.trk-sidebar-link').first().hover();
  await expect(page.locator('.trk-sidebar-nav')).toHaveAttribute('data-gliding','');
  await page.locator('main h1').hover();
  await expect(pill).toBeVisible();
  expect(Math.abs((await pill.boundingBox())!.y - (await active.boundingBox())!.y)).toBeLessThan(2);
});

test('расписание, заявки и уведомления сохраняют ширину вкладок', async ({page}) => {
  await login(page, 'tutor');
  for (const route of ['schedule', 'requests', 'notifications']) {
    await page.goto('/tutor/' + route);
    const tabs = page.getByRole('tablist').first().getByRole('tab');
    await expect(tabs.nth(1)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const positions = () => tabs.evaluateAll(items => items.map(item => [(item as HTMLElement).offsetLeft, (item as HTMLElement).offsetWidth]));
    const before = await positions();
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    expect(await positions(), route).toEqual(before);
    await expectNoHorizontalScroll(page);
  }
});
