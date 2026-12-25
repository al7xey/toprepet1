import { expect, test } from '@playwright/test';

test('Вход не дублируется в навигации и остаётся доступен с регистрации', async ({ page, viewport }, info) => {
  const next = '/book/ekaterina-morozova?start=2026-12-22T14%3A00%3A00.000Z';
  await page.goto('/login/?' + new URLSearchParams({ next }));
  const main = page.getByRole('main');
  const menuToggle = page.getByRole('button', { name: 'Открыть меню', exact: true });
  const signInLink = page.getByRole('link', { name: 'Войти', exact: true, includeHidden: true });
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(main.locator('.btn-primary')).toHaveText(['Войти']);
  if (viewport && viewport.width <= 960) {
    await menuToggle.tap();
    const menu = page.getByRole('dialog', { name: 'Меню сайта', exact: true });
    await expect(menu.getByRole('link', { name: 'Репетиторы', exact: true })).toBeVisible();
    if (process.env.BOOKING_LOGIN_PROOF_DIR) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path: `${process.env.BOOKING_LOGIN_PROOF_DIR}/${info.project.name}-login-menu.png`, animations: 'disabled'});
    }
    await expect(menu.getByRole('link', { name: 'Войти', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menuToggle).toBeFocused();
  }
  await expect(signInLink).toHaveCount(0);
  await expect(page).toHaveURL(url => url.pathname === '/login/' && url.searchParams.get('next') === next);
  const desktopNavFirst = page.getByRole('navigation', { name: 'Разделы сайта', exact: true })
    .getByRole('link', { name: 'Репетиторы', exact: true });
  const desktopSectionX = async () => {
    await expect(desktopNavFirst).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    return (await desktopNavFirst.boundingBox())!.x;
  };
  const loginSectionX = viewport && viewport.width > 960 ? await desktopSectionX() : undefined;

  await page.goto('/signup');
  if (viewport && viewport.width <= 960) await menuToggle.tap();
  await expect(page.getByRole('link', { name: 'Войти', exact: true }).first()).toBeVisible();
  if (loginSectionX !== undefined) expect(Math.abs(await desktopSectionX() - loginSectionX)).toBeLessThan(1);
});
