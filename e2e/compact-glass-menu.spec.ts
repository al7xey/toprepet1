import { expect, test } from '@playwright/test';

test.use({ hasTouch: true });

test('compact menu: a tap has no ring and Tab restores a visible ring', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Открыть меню' });
  await trigger.click();
  const close = page.getByRole('button', { name: 'Закрыть меню' });
  const panel = page.getByRole('dialog', { name: 'Меню сайта' });
  await expect(close).toBeFocused();
  await expect(close).toHaveCSS('outline-style', 'none');
  await expect(close).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Tab');
  const current = panel.getByRole('link', { name: 'Главная' });
  await expect(current).toBeFocused();
  await expect(current).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveCSS('outline-style', 'solid');
});

test('one vertical lens tracks a swipe in both directions and opens only on release', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP provides actual touch input');
  await page.setViewportSize({ width: 390, height: 844 });
  const touch = await context.newCDPSession(page);
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Открыть меню' });
  for (const [from,to,path] of [['Главная','Репетиторы',/\/teachers\/?$/],['Репетиторы','Главная',/\/$/]] as const) {
    await trigger.tap();
    const nav = page.getByRole('navigation', { name: 'Меню', exact: true });
    const first = nav.getByRole('link', { name: from });
    const last = nav.getByRole('link', { name: to });
    const lens = nav.locator('.trh-menu-lens');
    await expect(first).toHaveAttribute('aria-current', 'page');
    await expect(lens).toBeVisible();
    const [a,b] = await Promise.all([first.boundingBox(), last.boundingBox()]);
    const x = a!.x + a!.width / 2;
    const start = a!.y + a!.height / 2, end = b!.y + b!.height / 2;
    const before = page.url();
    await touch.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x,y:start}] });
    const middle = (start + end) / 2;
    await touch.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{x,y:middle}] });
    await expect(nav).toHaveAttribute('data-dragging','');
    await expect.poll(async () => Math.abs((await lens.boundingBox())!.y + a!.height / 2 - middle)).toBeLessThan(2);
    await touch.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{x,y:end}] });
    await expect(last).toHaveAttribute('data-highlight','');
    if(process.env.UX_EVIDENCE && from === 'Главная') await page.screenshot({path:process.env.UX_EVIDENCE+'/lens-'+process.env.UX_PHASE+'-phone.png'});
    // Only the moving lens may paint a surface while the original route remains current.
    await expect(first).toHaveCSS('background-image','none');
    await expect(first).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(first).toHaveAttribute('aria-current','page');
    await expect(page).toHaveURL(before);
    await touch.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    await expect(page).toHaveURL(path);
    await expect(nav).toHaveCount(0);
  }
  await trigger.tap();
  const nav = page.getByRole('navigation', { name:'Меню', exact:true });
  await nav.getByRole('link', { name:'Репетиторы' }).tap();
  await expect(page).toHaveURL(/\/teachers\/?$/);
});

test('cancelled touch returns the lens and does not leave the page', async ({ page,context,browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP provides actual touch input');
  await page.setViewportSize({ width: 390, height: 844 });
  const touch = await context.newCDPSession(page);
  await page.goto('/');
  await page.getByRole('button',{name:'Открыть меню'}).tap();
  const nav = page.getByRole('navigation',{name:'Меню',exact:true});
  const first = nav.getByRole('link',{name:'Главная'});
  const [a,b] = await Promise.all([first.boundingBox(),nav.getByRole('link',{name:'Репетиторы'}).boundingBox()]);
  const x = a!.x + a!.width / 2;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:a!.y+a!.height/2}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:b!.y+b!.height/2}]});
  await expect(nav).toHaveAttribute('data-dragging','');
  await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await expect(nav).not.toHaveAttribute('data-dragging','');
  await expect(first).toHaveAttribute('data-highlight','');
  await expect(nav).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
