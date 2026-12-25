import { expect, test } from '@playwright/test';

test('compact public toolbar: clear controls, one lens, explicit contrast fallback', async ({ page, browserName, context }) => {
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
  // The page stays live below the floating navigation, including during a wheel/touch scroll.
  const main = page.locator('main');
  expect(await dialog.evaluate(el => el.matches(':modal'))).toBe(false);
  await expect(main).toHaveCSS('mask-image','none');
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).overflowY)).not.toBe('hidden');
  const close = dialog.getByRole('button', {name:'Закрыть меню'});
  expect(await close.evaluate(el => { const r = el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); })).toBe(true);
  if (browserName === 'chromium') {
    const input = await context.newCDPSession(page);
    await input.send('Emulation.setTouchEmulationEnabled', {enabled:true});
    await input.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x:160,y:740}]});
    for (const y of [710,650,590,520,450]) await input.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:160,y}]});
    await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await input.detach();
  } else {
    await page.keyboard.press('PageDown');
  }
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => !!document.elementFromPoint(160,700)?.closest('main'))).toBe(true);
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
