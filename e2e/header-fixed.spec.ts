import { expect, test } from '@playwright/test';
import { desktopScale, expectNoHorizontalScroll, login } from './helpers';

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`шапка остаётся над страницей до конца прокрутки: ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const header = page.locator('.trh-public-nav > header');
    await expect(header).toBeVisible();
    const initial = (await header.boundingBox())!;
    const scale = await desktopScale(page);
    expect(Math.abs(initial.height - (width <= 760 ? 56 : width <= 960 ? 60 : 64) * scale)).toBeLessThan(0.1);
    expect(initial.y).toBeGreaterThanOrEqual(8);
    // White on white needs separation even when the decorative lens is unavailable.
    await expect(header).toHaveCSS('border-top-width', '0px');
    await expect(header).toHaveCSS('outline-style', 'none');
    expect(await header.evaluate(element => getComputedStyle(element).boxShadow
      .split(/,(?![^(]*\))/)
      .some(layer => !/inset|none/.test(layer)))).toBe(true);
    expect(await header.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(initial.height / (2 * scale) - 0.1);
    const signIn = header.getByRole('link', { name: 'Войти', exact: true });
    const action = (await signIn.boundingBox())!;
    expect(Math.abs(action.height - 44 * scale)).toBeLessThan(0.1);
    expect(action.y - initial.y).toBeGreaterThanOrEqual(6);
    expect(initial.y + initial.height - action.y - action.height).toBeGreaterThanOrEqual(6);
    expect(initial.x + initial.width - action.x - action.width).toBeGreaterThanOrEqual(8);
    const title = await page.locator('#hero-title').boundingBox();
    expect(title!.y).toBeGreaterThanOrEqual(initial.y + initial.height);
    await page.locator('footer').scrollIntoViewIfNeeded();
    await expect.poll(async () => Math.round((await header.boundingBox())!.y)).toBe(Math.round(initial.y));
    expect(await header.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    if (width <= 760) {
      const gaps = await header.evaluate(element => {
        const edge = element.getBoundingClientRect();
        const button = element.querySelector('.trh-burger')!.getBoundingClientRect();
        const signIn = element.querySelector('.trh-actions')!.getBoundingClientRect();
        return [button.left - signIn.right, edge.right - button.right, button.top - edge.top, edge.bottom - button.bottom];
      });
      expect(gaps.map(Math.round)).toEqual([6, 6, 6, 6]);
      await expect(header.locator('.trh-burger')).toHaveCSS('width', '44px');
      await expect(header.locator('.trh-burger')).toHaveCSS('height', '44px');
      await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Меню сайта' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Меню сайта' })).toHaveCount(0);
    }
    await signIn.click();
    await expect(page).toHaveURL(/\/login\/?$/);
  });
}

for (const width of [320, 390]) {
  test(`вошедший пользователь видит «Кабинет» и меню без сжатия: ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 568 });
    await login(page, 'student');
    await page.goto('/');
    const header = page.locator('.trh-public-nav > header');
    const account = header.getByRole('link', { name: 'Кабинет', exact: true });
    const menu = header.getByRole('button', { name: 'Открыть меню', exact: true });
    await page.locator('footer').scrollIntoViewIfNeeded();
    await expectNoHorizontalScroll(page);
    const [bar, button, toggle] = await Promise.all([header.boundingBox(), account.boundingBox(), menu.boundingBox()]);
    expect(bar!.height).toBe(56);
    expect(button!.height).toBe(44);
    expect(button!.width).toBeGreaterThanOrEqual(44);
    const inset = (bar!.height - button!.height) / 2;
    expect(Math.round(toggle!.x - button!.x - button!.width)).toBe(inset);
    expect(Math.round(bar!.x + bar!.width - toggle!.x - toggle!.width)).toBe(inset);
    const wordmarkEnd = await header.locator('.logo').evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().right;
    });
    expect(button!.x - wordmarkEnd).toBeGreaterThanOrEqual(inset - 0.5);
    await account.click();
    await expect(page).toHaveURL(/\/me\//);
  });
}

test('белая подложка закрывает верхний безопасный отступ и не съедает начало страницы', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/);
  // Chromium/WebKit do not expose the real iPhone notch. Inject a preview inset and check geometry.
  await page.addStyleTag({ content: '.tr { --tr-public-safe-top: 40px; }' });
  const nav = page.locator('.trh-public-nav');
  const checkCover = () => nav.evaluate((element) => {
    const cover = getComputedStyle(element, '::before');
    const rect = element.getBoundingClientRect();
    return { top: rect.top + parseFloat(cover.top), color: cover.backgroundColor, left: rect.left + parseFloat(cover.left), barTop: rect.top };
  });
  const title = (await page.locator('#hero-title').boundingBox())!;
  expect(title.y).toBeGreaterThanOrEqual(48 + 56);
  await page.locator('footer').scrollIntoViewIfNeeded();
  expect(await checkCover()).toMatchObject({ top: 0, color: 'rgb(255, 255, 255)', barTop: 48 });
  expect((await checkCover()).left).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  expect(await checkCover()).toMatchObject({ top: 0, color: 'rgb(255, 255, 255)', barTop: 48 });
  await expect(page.getByRole('button', { name: 'Закрыть меню' })).toBeVisible();
});

test('TRD-110: из середины каталога доступны меню и поиск без долгой прокрутки', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 568 });
    await page.goto('/teachers/');
    const header = page.locator('.trh-public-nav > header');
    const search = page.locator('main .trh-catalog-search input');
    await expect(header).toBeVisible();
    const initial = (await header.boundingBox())!;
    await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
    expect((await header.boundingBox())!.y).toBe(initial.y);
    if (width <= 960) {
      await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
      const menu=page.getByRole('dialog',{name:'Меню сайта'});
      await expect(menu.getByRole('button',{name:'К поиску',exact:true})).toHaveCount(0);
      await menu.getByRole('link',{name:'Репетиторы',exact:true}).click();
    } else await page.getByRole('button', { name: 'К поиску', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Меню сайта' })).toHaveCount(0);
    await expect(search).toBeFocused();
    expect((await search.boundingBox())!.y).toBeGreaterThanOrEqual(initial.y + initial.height);
    await expectNoHorizontalScroll(page);
  }
});

test('немодальное мобильное меню пропускает Tab на страницу и возвращает фокус по Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Открыть меню', exact: true });
  const close = page.getByRole('button', { name: 'Закрыть меню', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Меню сайта' });
  const session = dialog.getByRole('link', { name: 'Войти', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('link', {name:'Главная',exact:true})).toBeFocused();
  await session.focus();
  await page.keyboard.press('Tab');
  await expect.poll(() => page.locator('main').evaluate(el => el.contains(document.activeElement))).toBe(true);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(dialog).toHaveCount(0);
  // An outside tap dismisses without consuming the page action.
  await trigger.click();
  await page.mouse.click(4, 400);
  await expect(dialog).toHaveCount(0);
  // Switching to desktop while open must not leave the page inert.
  await trigger.click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dialog).toHaveCount(0);
  await page.locator('header').getByRole('link', { name: 'Войти', exact: true }).click();
  await expect(page).toHaveURL(/\/login\/?$/);
});

test('на ширине 320 px все варианты «Готов помочь сейчас» читаемы и работают', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 'tutor');
  await page.goto('/tutor/lessons');
  const card = page.locator('.ready-card');
  await expect(card).toBeVisible();
  for (const [label, duration] of [['30 минут', 30], ['60 минут', 60], ['2 часа', 120]] as const) {
    const button = card.getByRole('button', { name: label, exact: true });
    await expect(button).toBeVisible();
    await expect.poll(() => button.evaluate(element => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const rect = text.getBoundingClientRect(), box = element.getBoundingClientRect();
      return Math.min(box.height - 44, box.width - 44, rect.left - box.left - 8, box.right - rect.right - 8);
    }), `${label}: цель не меньше 44px, текст не ближе 8px к краям`).toBeGreaterThanOrEqual(0);
    const brokenWords = await button.evaluate(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const broken: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of (node.textContent ?? '').matchAll(/\S+/gu)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => rect.top));
          if (lines.size > 1) broken.push(word[0]);
        }
      }
      return broken;
    });
    expect(brokenWords, `${label}: перенос возможен лишь между словами`).toEqual([]);
    await button.click();
    await expect(card.getByText(/^Включено до/)).toBeVisible();
    await expect(page.getByText(`Вас видно ещё ${duration} минут`, { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Выключить', exact: true }).click();
  }
  await expectNoHorizontalScroll(page);
});
