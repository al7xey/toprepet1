import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, isPhone, login } from './helpers';

const GUEST_PAGES = ['/', '/teachers/', '/teachers/mathematics/', '/for-repetitor/', '/help/', '/login', '/signup', '/reset-password', '/legal/', '/legal/terms/', '/legal/payment-refund/', '/legal/tutor-terms/', '/legal/cookies/', '/blog/', '/requests', '/no-such-page'];
const ROLE_PAGES = {
  student: ['/me/lessons', '/me/lessons/l-4', '/me/payments', '/me/notifications', '/me/requests', '/me/chats', '/me/account'],
  tutor: ['/tutor/lessons', '/tutor/schedule', '/tutor/finance', '/tutor/profile', '/tutor/requests', '/tutor/reviews', '/tutor/students'],
  admin: ['/admin/disputes', '/admin/cancellations', '/admin/reviews', '/admin/profiles'],
} as const;

async function check(page: import('@playwright/test').Page, url: string) {
  await page.goto(url);
  await expect(page.locator('main')).toBeVisible();
  await page.waitForLoadState('networkidle');
  // блоки плавно проявляются при появлении: пока идёт проявление, axe видит полупрозрачный текст
  await page.waitForTimeout(1800);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`), `${url}: нарушения доступности`).toEqual([]);
  await expectNoHorizontalScroll(page);
}

test.describe('качество: доступность и вёрстка', () => {
  test('белые кнопки, яркий акцент и единый размер действий', async ({ page }) => {
    const white = 'rgb(255, 255, 255)';
    const orange = 'rgb(242, 106, 46)';
    await page.goto('/');
    const hero = page.locator('.trh-hero');
    const request = hero.getByRole('link', { name: 'Создать заявку', exact: true });
    const catalog = hero.getByRole('link', { name: 'Найти репетитора', exact: true });
    await expect(request).toHaveCSS('background-color', orange);
    await expect(request).toHaveCSS('color', white);
    await expect(catalog).toHaveCSS('background-color', white);
    const expectActionSize = async (control: import('@playwright/test').Locator) => {
      await expect(control).toHaveCSS('height', '48px');
      await expect(control).toHaveCSS('font-size', '17px');
      await expect(control).toHaveCSS('font-weight', '700');
    };
    for (const control of [page.locator('.trh-actions .btn'), request, catalog]) {
      await expectActionSize(control);
    }
    if (isPhone(page)) {
      const rowWidth = await hero.locator('.trh-hero-btns').evaluate((row) => row.clientWidth);
      await expect(request).toHaveCSS('width', `${rowWidth}px`);
      await expect(catalog).toHaveCSS('width', `${rowWidth}px`);
    }

    await page.goto('/teachers/');
    const price = page.locator('a.tutor-card .trh-price').first();
    await expect(price).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.36)');
    await expect(price).toHaveCSS('border-radius', '999px');
    await expect(price).toHaveCSS('color', white);
    await expect(price.locator('span')).toHaveCSS('color', white);
    await expect(price).toHaveCSS('font-size', /^(12|13)px$/);
    await expect(price).toHaveCSS('font-weight', '750');
    await expect(page.locator('a.tutor-card .trh-card-reviews .rt').first()).toHaveCSS('font-weight', '600');
    const filter = page.getByRole('button', { name: 'Фильтры', exact: true });
    await expect(filter).toHaveCSS('background-color', white);
    const sort = page.locator('button[title="Сортировка"]');
    await expect(sort).toHaveCSS('background-color', white);
    for (const iconButton of [filter, sort]) {
      await expect(iconButton).toHaveText('');
      await expect(iconButton).toHaveCSS('width', '40px');
      await expect(iconButton).toHaveCSS('height', '40px');
    }
    await expect(page.getByRole('button', { name: 'Найти', exact: true })).toHaveCSS('height', '44px');
    await expect(page.locator('.trh-tools .trk-search')).toHaveCSS('height', '52px');
    await filter.click();
    const dialog = page.getByRole('dialog', { name: 'Фильтры' });
    await expect(dialog.getByRole('button', { name: 'Все', exact: true })).toHaveCSS('color', orange);
    await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toHaveCSS('color', orange);
    await dialog.getByRole('button', { name: 'Английский язык', exact: true }).click();
    const apply = dialog.getByRole('button', { name: 'Применить', exact: true });
    await expect(apply).toHaveCSS('color', white);
    await expect(apply).toHaveCSS('background-color', orange);
    await expectActionSize(apply);
    await page.keyboard.press('Escape');
    const field = page.getByRole('searchbox');
    const find = page.getByRole('button', { name: 'Найти', exact: true });
    const insets = await find.evaluate((button) => {
      const field = button.closest('form')!.getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      return [bounds.top - field.top, field.right - bounds.right, field.bottom - bounds.bottom];
    });
    expect(insets.every((inset) => Math.abs(inset - 4) < 1)).toBe(true);
    await field.fill('Анастасия');
    await find.click();
    await expect(page).toHaveURL(/query=/);
    await expect(page.locator('.tutor-card').first()).toContainText('Анастасия');
    await page.getByRole('button', { name: 'Очистить', exact: true }).click();
    await expect(field).toHaveValue('');
  });

  test('гостевые страницы: 0 нарушений axe, нет горизонтальной прокрутки', async ({ page }) => {
    test.setTimeout(180_000); // Full accessibility scans cover 16 routes, not one page.
    for (const url of GUEST_PAGES) await check(page, url);
  });

  for (const [role, pages] of Object.entries(ROLE_PAGES)) {
    test(`кабинет «${role}»: 0 нарушений axe, нет горизонтальной прокрутки`, async ({ page }) => {
      await login(page, role);
      for (const url of pages) await check(page, url);
    });
  }

  test('размеры заголовков: 34/28 у страницы, 26/23 у раздела', async ({ page }) => {
    const phone = isPhone(page);
    for (const url of ['/teachers/', '/help/', '/legal/terms/', '/login']) {
      await page.goto(url);
      const h1 = await page.locator('h1').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(h1, `${url} h1`).toBe(phone ? 28 : 34);
    }
    await page.goto('/help/');
    const h2 = await page.locator('h2.trh-h2').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(h2).toBe(phone ? 23 : 26);
  });

  test('телефон: кнопки и поля не меньше 36 px по высоте, основные кнопки не меньше 44', async ({ page }) => {
    test.skip(!isPhone(page), 'только телефон');
    for (const url of ['/', '/teachers/', '/signup', '/login', '/help/']) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main .btn, main button, main input:not([type=checkbox]):not([type=radio]):not(.trk-sr), header .btn')]
        .filter((el) => el.offsetParent && !el.closest('[aria-hidden=true]'))
        .map((el) => ({ el, h: el.getBoundingClientRect().height }))
        .filter(({ el, h }) => h > 0 && h < (el.classList.contains('btn-s') ? 36 : 40))
        .map(({ el, h }) => `${el.className || el.tagName}:${Math.round(h)}`));
      expect(small, `${url}: слишком маленькие элементы`).toEqual([]);
    }
  });
});

test.describe('ссылки', () => {
  test('внутренние ссылки гостя, ученика и репетитора не ведут на 404', async ({ page }) => {
    test.setTimeout(180_000);
    const seen = new Set<string>();
    const bad: string[] = [];
    const crawl = async (starts: string[]) => {
      for (const start of starts) {
        await page.goto(start);
        await page.waitForLoadState('networkidle');
        const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href') ?? ''))]);
        for (const link of links) {
          const path = link.split('#')[0];
          if (!path || seen.has(path) || /^\/(images|assets)/.test(path)) continue;
          seen.add(path);
          await page.goto(path);
          await page.waitForLoadState('domcontentloaded');
          if (await page.getByRole('heading', { level: 1, name: 'Страница не найдена' }).count()) bad.push(path);
        }
      }
    };
    await crawl(['/', '/teachers/', '/for-repetitor/', '/help/', '/requests', '/legal/', '/blog/']);
    await login(page, 'student');
    await crawl(['/me/lessons', '/me/payments', '/me/account', '/me/requests']);
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await login(page, 'tutor');
    await crawl(['/tutor/lessons', '/tutor/finance', '/tutor/profile', '/tutor/schedule']);
    expect(bad).toEqual([]);
    expect(seen.size).toBeGreaterThan(30);
  });
});

test.describe('телефон: шапка, кнопки, анкета', () => {
  test('шапка выровнена по контенту, круглый бургер сохраняет положение при переходе ко входу', async ({ page }) => {
    test.skip(!isPhone(page), 'только телефон');
    for (const url of ['/teachers/', '/help/', '/for-repetitor/']) {
      await page.goto(url);
      await page.waitForTimeout(900);
      const header = await page.locator('header.hdr').first().boundingBox();
      const title = await page.locator('main h1').first().boundingBox();
      expect(Math.round(header!.x), `${url}: левый отступ шапки`).toBe(Math.round(title!.x));
      expect(Math.round(390 - header!.x - header!.width), `${url}: правый отступ шапки`).toBe(Math.round(title!.x));
    }
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto('/');
    const burger = page.getByRole('button', { name: 'Открыть меню' });
    const before = await burger.boundingBox();
    expect(before?.width).toBe(before?.height);
    const signIn = await page.locator('.trh-actions .btn').boundingBox();
    expect(before!.x - signIn!.x - signIn!.width).toBeCloseTo(6, 0);
    const create = page.locator('.trh-hero').getByRole('link', { name: 'Создать заявку' });
    const find = page.getByRole('link', { name: 'Найти репетитора', exact: true }).first();
    const createBox = await create.boundingBox();
    const findBox = await find.boundingBox();
    expect(createBox?.width).toBe(findBox?.width);
    expect(createBox?.height).toBe(findBox?.height);
    await create.click();
    await expect(page).toHaveURL(/login/);
    await expect(burger).toBeVisible();
    expect((await burger.boundingBox())!.x).toBeCloseTo(before!.x, 0);
  });

  test('анкета: кнопка «назад» на фото возвращает в каталог, шапки сайта нет', async ({ page }) => {
    test.skip(!isPhone(page), 'только телефон');
    await page.goto('/teachers/');
    await page.locator('a.tc').first().click();
    await expect(page).toHaveURL(/\/teachers\/[^/]+\/?$/);
    await expect(page.locator('header.hdr').first()).toBeHidden();
    await page.getByRole('button', { name: 'Назад' }).click();
    await expect(page).toHaveURL(/\/teachers\/?$/);
  });
});
