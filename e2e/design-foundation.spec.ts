import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

// axe can skip fixed, occluded or offscreen text. Cover the actual controls as well.
test('небольшие кнопки на оранжевом читаемы до и после наведения', async ({ page }) => {
  for (const [url, selector] of [
    ['/', 'header .btn-primary'],
    ['/reset-password', 'main .btn-primary'],
    ['/blog/admin/login/', '.blog-login .blog-button'],
  ]) {
    await page.goto(url);
    const button = page.locator(selector);
    await expect(button).toBeVisible();
    for (const hover of [false, true]) {
      if (hover) await button.hover();
      await expect(button).toHaveCSS('background-color', 'rgb(242, 106, 46)');
      await expect(button).toHaveCSS('font-size', '17px');
      // #161d2a on #f26a2e = 5.53:1. Hover may outline the edge, never tint the entire fill.
      await expect(button).toHaveCSS('color', 'rgb(22, 29, 42)');
      await expect(button).toHaveCSS('background-image', 'none');
      await expect(button).not.toHaveCSS('box-shadow', /999px/);
    }
    await expectNoHorizontalScroll(page);
  }
});

test('фокус обводит всё поле, а у кнопок внутри есть своя область нажатия', async ({ page }) => {
  for (const [url, input, wrapper, button] of [
    ['/login', 'input[type=password]', '.trk-input-box', '.trk-eye'],
    ['/teachers/', 'input[type=search]', '.trk-search', '.trk-search-clear'],
  ]) {
    await page.goto(url);
    const field = page.locator('main').locator(wrapper).filter({ has: page.locator(input) }).first();
    const control = field.locator(input);
    await control.fill('text');
    await expect(field).toHaveCSS('outline-style', 'solid');
    await expect(field).toHaveCSS('outline-color', 'rgb(32, 40, 56)');
    await expect(control).toHaveCSS('outline-style', 'none');
    const action = field.locator(button);
    await expect(action).toBeVisible();
    const box = (await action.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page);
  }
});

test('в заявке действие раскрытия предметов читается на белом фоне', async ({ page }) => {
  await page.goto('/me/requests/new');
  const more = page.getByRole('button', { name: 'Все', exact: true });
  await expect(more).toBeVisible();
  await expect(more).toHaveCSS('color', 'rgb(200, 70, 15)');
  await more.click();
  await expect(page.getByRole('button', { name: 'Свернуть', exact: true })).toHaveAttribute('aria-expanded', 'true');
});
