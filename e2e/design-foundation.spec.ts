import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

// axe can skip fixed, occluded or offscreen text. Cover the actual controls as well.
function luminance(color: string) {
  const values = color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
  const linear = values.map(value => {
    const n = value / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrast(first: string, second: string) {
  const pair = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (pair[0] + 0.05) / (pair[1] + 0.05);
}

test('основные кнопки контрастны до и после наведения', async ({ page }) => {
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
      const colors = await button.evaluate(el => {
        const { backgroundColor, backgroundImage, color, fontSize, fontWeight } = getComputedStyle(el);
        return { color, backgrounds: backgroundImage.match(/rgba?\([^)]+\)/g) ?? [backgroundColor], large: parseFloat(fontSize) >= 24 || (parseFloat(fontSize) >= 18.67 && Number(fontWeight) >= 700) };
      });
      const target = colors.large ? 3 : 4.5;
      for (const background of colors.backgrounds) {
        expect(contrast(colors.color, background), `${url}, ${hover ? 'hover' : 'rest'}: ${colors.color} / ${background}`).toBeGreaterThanOrEqual(target);
      }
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
    await page.keyboard.press('Tab');
    await control.focus();
    await expect(control).toBeFocused();
    await control.fill('text');
    const outline=await field.evaluate(el=>{
      if(el.matches('.trk-input-box')){
        const rim=getComputedStyle(el,'::after');
        const color=rim.boxShadow.match(/rgba?\([^)]+\)/)?.[0];
        return {color:color??'',weight:rim.boxShadow.includes('0px 0px 0px 2px')&&rim.boxShadow.includes('inset'),contained:rim.left==='0px'&&rim.right==='0px'&&rim.pointerEvents==='none'};
      }
      const rim=getComputedStyle(el);
      // The desktop frame scales by CSS zoom: Chromium rounds to screen pixels, not computed CSS pixels.
      const scale=el instanceof HTMLElement && el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
      const ink=parseFloat(rim.outlineWidth)*scale, inset=parseFloat(rim.outlineOffset)*scale;
      return {color:rim.outlineColor,weight:rim.outlineStyle==='solid' && ink>=1.99 && ink<=3,contained:inset<=-1.9 && inset>=-3};
    });
    expect(outline.weight,'Focus draws a single 2px marker on the containing field: '+JSON.stringify(outline)).toBe(true);
    expect(outline.contained,'The marker stays inside the complete field, not around its input only').toBe(true);
    expect(contrast(outline.color, 'rgb(255,255,255)')).toBeGreaterThanOrEqual(3);
    await expect(control).toHaveCSS('outline-style', 'none');
    const action = field.locator(button);
    await expect(action).toBeVisible();
    const box = (await action.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page);
  }
});

test('в заявке раскрытие предметов выделено компактной матовой кнопкой', async ({ page }) => {
  await page.goto('/me/requests/new');
  const more = page.getByRole('button', { name: 'Все', exact: true });
  await expect(more).toBeVisible({ timeout: 20_000 });
  const box = (await more.boundingBox())!;
  const styles = await more.evaluate(el => {
    const css = getComputedStyle(el);
    return { width: parseFloat(css.width), height: parseFloat(css.height) };
  });
  expect(styles.width).toBeCloseTo(64, 1);
  expect(styles.height).toBeCloseTo(44, 1);
  // Desktop scales the interface as a whole; the target and pill proportions must hold.
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width / box.height).toBeCloseTo(64 / 44, 2);
  await expect(more).toHaveCSS('border-radius', '999px');
  await expect(more).toHaveCSS('padding', '0px');
  expect(parseFloat(await more.evaluate(el => getComputedStyle(el).fontSize))).toBeLessThanOrEqual(14);
  await expect(more).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(more).toHaveCSS('background-image', 'none');
  await expect(more).toHaveCSS('box-shadow', 'none');
  const background = await more.evaluate(el => getComputedStyle(el).backgroundColor);
  expect(contrast(background, 'rgb(255,255,255)')).toBeGreaterThanOrEqual(7);
  await expect(more.locator('svg,.i')).toHaveCount(0);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Tab');
  await more.focus();
  await expect(more).toHaveCSS('outline-style', 'solid');
  await more.press('Enter');
  const less = page.getByRole('button', { name: 'Свернуть', exact: true });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  await less.press('Space');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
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
