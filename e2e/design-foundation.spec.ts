import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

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
      await expect(button).toHaveCSS('font-size', '19px');
      // White on #f26a2e is 3.05:1. The 19 px bold label qualifies as large text.
      await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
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
  expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(more).toHaveCSS('color', 'rgb(36, 36, 40)');
  await more.click();
  await expect(page.getByRole('button', { name: 'Свернуть', exact: true })).toHaveAttribute('aria-expanded', 'true');
});

test('Единый радиус кнопок сохраняется при клавиатурном фокусе', async ({ page }) => {
  for (const [url, selector] of [
    ['/reset-password', 'header .btn-primary, main .btn-primary'],
    ['/blog/admin/login/', '.blog-login .blog-button'],
    ['/book/ekaterina-morozova?kind=regular', '.trk-summary button.btn-primary'],
  ]) {
    if (url.startsWith('/book/')) await login(page, 'student');
    await page.goto(url);
    const buttons = page.locator(selector);
    await expect(buttons.first(), url).toBeVisible();
    await page.keyboard.press('Tab');
    for (const button of await buttons.all()) {
      await expect(button).toBeEnabled();
      await expect(button).toHaveCSS('border-radius', '999px');
      await button.focus();
      await expect(button).toBeFocused();
      expect(await button.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
      await expect(button).toHaveCSS('border-radius', '999px');
      await expect(button).toHaveCSS('outline-style', 'solid');
    }
    await expectNoHorizontalScroll(page);
  }
});
