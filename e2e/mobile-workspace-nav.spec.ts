import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Использует демо-аккаунты');

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
  test.describe(`Мобильный кабинет · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    const check = (project: string) => test.skip(project !== 'desktop', 'Мобильный размер задаётся сценарием');

    for (const role of ['student', 'tutor'] as const) {
      test(`разборы сохраняют разделы кабинета: ${role}`, async ({ page }, info) => {
        check(info.project.name);
        await login(page, role);
        const account = role === 'tutor' ? '/tutor/account' : '/me/account';
        await page.goto(account);
        const dock = page.getByRole('navigation', { name: 'Разделы', exact: true });
        await expect(dock.getByRole('link')).toHaveCount(role === 'student' ? 5 : 4);
        const profile = dock.getByRole('link', { name: 'Профиль', exact: true });
        const study = page.getByRole('main').getByRole('navigation', { name: 'Разделы кабинета', exact: true })
          .getByRole('link', { name: 'Тестирование', exact: true });
        await study.press('Enter');
        await expect(page.getByRole('heading', { name: 'Тестирование', exact: true })).toBeVisible();
        await expect(dock).toBeVisible();
        await expect(profile).toHaveAttribute('aria-current', 'page');
        await page.getByRole('link', { name: 'Проценты от числа' }).click();
        await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
        await expect(profile).toHaveAttribute('aria-current', 'page');
        await profile.press('Enter');
        await expect(page).toHaveURL(new RegExp(account + '$'));
        await expectNoHorizontalScroll(page);
      });
    }

    test('точка непрочитанного видна и исчезает после чтения', async ({ page }, info) => {
      check(info.project.name);
      await login(page, 'student');
      await page.goto('/me/account');
      const dock = page.getByRole('navigation', { name: 'Разделы', exact: true });
      const chats = dock.getByRole('link', { name: /^Чаты/ });
      await expect(chats).toHaveAccessibleName(/^Чаты\s*, непрочитанных: 1$/);
      const dot = chats.locator('.dot');
      await expect(dot).toBeVisible();
      await expect(dot).toHaveAttribute('aria-hidden', 'true');
      await expect(dot).toHaveCSS('background-color', await chats.evaluate((link) => getComputedStyle(link).color));
      await chats.press('Enter');
      await page.locator('a.tg-row[href$="/c-1"]').click();
      await expect(page.locator('.tg-thread').getByText('Отлично, тогда до четверга!', { exact: true })).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/me\/chats$/);
      await expect(dock).toBeVisible();
      await expect(chats).toHaveAccessibleName('Чаты');
      await expect(dot).toHaveCount(0);
    });

    test('нижнее меню не закрывает фокус в недельном расписании', async ({ page }, info) => {
      check(info.project.name);
      await login(page, 'tutor');
      await page.goto('/tutor/schedule');
      await page.getByRole('tab', { name: 'Неделя', exact: true }).press('Enter');
      await expect(page.locator('.trk-weekday').last()).toBeVisible();
      const bounds = () => page.evaluate(() => {
        const focus = document.activeElement;
        const dock = document.querySelector('.trk-app > .trk-tabbar');
        if (!focus?.closest('.trk-weekday') || !dock || !focus.matches(':focus-visible')) return null;
        const control = focus.getBoundingClientRect();
        const bar = dock.getBoundingClientRect();
        return {
          overlap: control.bottom > bar.top + 1 && control.top < bar.bottom &&
            control.left < bar.right && control.right > bar.left,
          viewport: control.top >= 0 && control.bottom <= innerHeight,
          label: focus.getAttribute('aria-label') ?? focus.textContent,
        };
      });
      const examined = new Set<string>();
      for (let i = 0; i < 36; i++) {
        await page.keyboard.press('Tab');
        const control = await bounds();
        if (!control) continue;
        examined.add(control.label ?? '');
        await expect.poll(async () => (await bounds())?.overlap, control.label ?? '').toBe(false);
        expect((await bounds())?.viewport).toBe(true);
      }
      expect(examined.size).toBeGreaterThan(7);
      await expectNoHorizontalScroll(page);
    });
  });
}
