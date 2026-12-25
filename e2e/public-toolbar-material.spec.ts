import { expect, test } from '@playwright/test';

test('compact public toolbar: clear controls, one lens, explicit contrast fallback', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/teachers/');
  const header = page.locator('.trh-public-nav header');
  const burger = header.getByRole('button', { name: 'Открыть меню' });
  const search = page.locator('.catalog-search-main');
  const filter = page.locator('.trh-chips .chipf:not(.on)').first();
  const signIn = header.getByRole('link', { name: 'Войти', exact: true });
  const primary = await signIn.evaluate(el => getComputedStyle(el).backgroundImage);
  for (const control of [header, burger, search, filter]) {
    await expect(control).toBeVisible();
    await expect(control).toHaveCSS('background-image', /linear-gradient\(.*rgba\(/);
    await expect(control).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(control).toHaveCSS('box-shadow', 'none');
  }
  await burger.click();
  const dialog = page.getByRole('dialog', { name: 'Меню сайта' });
  for (const el of [dialog.locator('.trh-menu'), dialog.locator('.trh-menu-lens'), dialog.getByRole('button', { name: 'Закрыть меню' })]) {
    await expect(el).toBeVisible();
    await expect(el).toHaveCSS('background-image', /linear-gradient\(.*rgba\(/);
    await expect(el).toHaveCSS('box-shadow', 'none');
  }
  // A clear panel must not place background search labels under its own links.
  const main = page.locator('main');
  await dialog.locator('.trh-menu').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const panel = await dialog.locator('.trh-menu').boundingBox();
  const cut = await main.evaluate(el => {
    const css = getComputedStyle(el), box = el.getBoundingClientRect();
    const [x,y] = css.getPropertyValue('--cut-origin').trim().split(/\s+/).map(parseFloat);
    const [w,h] = css.getPropertyValue('--cut-size').trim().split(/\s+/).map(parseFloat);
    return { x:box.x+x, y:box.y+y, w, h, mask:css.maskImage };
  });
  expect(cut.mask).not.toBe('none');
  for (const [actual,expected] of [[cut.x,panel!.x],[cut.y,panel!.y],[cut.w,panel!.width],[cut.h,panel!.height]])
    expect(Math.abs(actual-expected)).toBeLessThan(1);
  await page.keyboard.press('Escape');
  await expect(main).not.toHaveAttribute('data-menu-underlay','');
  await expect(burger).toBeFocused();
  await page.emulateMedia({ contrast: 'more' });
  for (const el of [header, burger, search, filter]) {
    await expect(el).toHaveCSS('background-image', 'none');
    await expect(el).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  }
  await expect(signIn).toHaveCSS('background-image', primary);
});
