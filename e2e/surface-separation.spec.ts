import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('стеклянная шторка: нет кольца после тапа, клавиатурный фокус не теряется', async ({ page }) => {
  await page.goto('/teachers/');
  const trigger = page.getByRole('button', { name: /^Сортировка/ });
  if (await page.evaluate(() => matchMedia('(pointer:coarse)').matches)) await trigger.tap();
  else await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Сортировка' });
  const close = sheet.locator('.trh-fpage-cancel');
  const canvas = page.locator('.tr:has(> dialog.trh-fpage[open]) > .wash');
  await expect(sheet).toBeVisible();
  await expect(close).toBeFocused();
  await expect(close).toHaveCSS('outline-style', 'none');
  await expect(close).toHaveCSS('border-top-style', 'none');
  const sheetSkin = await sheet.evaluate(n => ({
    fill: getComputedStyle(n).backgroundImage,
    color: getComputedStyle(n).backgroundColor,
    filter: getComputedStyle(n).filter,
    transparencyOff: matchMedia('(prefers-contrast:more), (forced-colors:active), (prefers-reduced-transparency:reduce)').matches,
    supported: CSS.supports('backdrop-filter','blur(1px)') || CSS.supports('-webkit-backdrop-filter','blur(1px)'),
  }));
  if (!sheetSkin.transparencyOff && sheetSkin.supported) {
    expect(sheetSkin.fill).toBe('none');
    expect(sheetSkin.color).toBe('rgb(255, 255, 255)');
    expect(sheetSkin.filter, 'размывается фон, не текст диалога').toBe('none');
    await expect(canvas).toHaveCSS('filter', /blur\(/);
    await expect(sheet.locator('.trh-fpage-foot')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await expect(close).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Escape');
  await expect(sheet).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(page.locator('.wash').first()).toHaveCSS('filter', 'none');
});

test('форма регистрации и вторичные действия: видимая граница сохранена в обычном состоянии', async ({ page }) => {
  await page.goto('/signup/');
  const field = page.getByLabel('Имя', { exact:true }).locator('..');
  await expect(field).toBeVisible();
  const readRim = () => field.evaluate(n => getComputedStyle(n,'::after').boxShadow);
  await expect.poll(readRim).toContain('inset');
  const rim = await readRim();
  expect(rim, 'белая кромка пропадает на светлой части формы').not.toMatch(/rgba?\(255, 255, 255/);
  await page.goto('/help/');
  const lessons = page.getByRole('link',{name:'Открыть мои уроки'});
  await expect(lessons).toHaveCSS('border-top-style','solid');
  expect(await lessons.evaluate(n=>getComputedStyle(n).borderTopColor)).not.toMatch(/transparent|rgba\(0, 0, 0, 0\)/);
});

test('нижняя стеклянная навигация над списком: читаемые значки и пять переходов', async ({ page }) => {
  await page.setViewportSize({width:320,height:844});
  await login(page,'student');
  await page.goto('/me/tutors');
  const dock = page.locator('.trk-tabbar.tabbar');
  await expect(dock).toBeVisible();
  await expect(dock.getByRole('link')).toHaveCount(5);
  const surface=await dock.evaluate(el=>({bg:getComputedStyle(el).backgroundImage,normal:!matchMedia('(prefers-contrast:more), (forced-colors:active), (prefers-reduced-transparency:reduce)').matches}));
  if(surface.normal) {
    expect(surface.bg).toMatch(/linear-gradient.*rgba/);
    const alphas=[...surface.bg.matchAll(/rgba\([^)]*,\s*([0-9.]+)\)/g)].map(match=>Number(match[1]));
    expect(alphas.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...alphas)).toBeGreaterThanOrEqual(.5); // keep icons legible over photos
    expect(Math.max(...alphas)).toBeLessThan(.85); // even the center must transmit the page
  }
  await page.evaluate(()=>window.scrollBy(0,200));
  await dock.getByRole('link',{name:/Чаты/}).click();
  await expect(page).toHaveURL(/\/me\/chats/);
});
