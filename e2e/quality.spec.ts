import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, isPhone, login } from './helpers';

const GUEST_PAGES = ['/', '/teachers/', '/teachers/anna-sokolova/', '/for-repetitor/', '/help/', '/login', '/signup', '/reset-password', '/legal/', '/legal/terms/', '/legal/payment-refund/', '/legal/tutor-terms/', '/legal/cookies/', '/blog/', '/requests', '/no-such-page'];
const ROLE_PAGES = {
  student: ['/me/lessons', '/me/lessons/l-4', '/me/notifications', '/me/requests', '/me/chats', '/me/account'],
  tutor: ['/tutor/lessons', '/tutor/schedule', '/tutor/finance', '/tutor/profile', '/tutor/requests', '/tutor/reviews', '/tutor/students'],
  admin: ['/admin/disputes', '/admin/cancellations', '/admin/reviews', '/admin/profiles'],
} as const;

async function check(page: import('@playwright/test').Page, url: string) {
  await page.goto(url);
  // An SSR session placeholder is not the cabinet and must not be sent to Axe.
  await expect(page.locator('main:not(.trk-session-state)'), url).toBeVisible({ timeout: 12_000 });
  await page.waitForLoadState('networkidle');
  // блоки плавно проявляются при появлении: пока идёт проявление, axe видит полупрозрачный текст
  await page.waitForTimeout(1800);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`), `${url}: нарушения доступности`).toEqual([]);
  await expectNoHorizontalScroll(page);
}

test.describe('качество: доступность и вёрстка', () => {
  test('главная: поиск, заявка и разборы доступны с первого экрана', async ({ page }) => {
    await page.goto('/');
    const hero = page.getByRole('region', { name: /Найдите своего репетитора/ });
    const search = hero.getByRole('search');
    const input = search.getByRole('searchbox', { name: 'Предмет или имя репетитора' });
    const find = search.getByRole('button', { name: 'Найти репетитора' });
    const paths = hero.getByRole('navigation', { name: 'Помощь с учёбой' });
    const request = paths.getByRole('link', { name: /^Создать заявку/ });
    const learn = paths.getByRole('link', { name: /^Разборы заданий/ });
    await expect(learn).toHaveAttribute('href', '/learn');
    await expect(request).toHaveAttribute('href', '/me/requests/new');
    for (const control of [input, find, request, learn]) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    await expect(find).toHaveCSS('color', 'rgb(255, 255, 255)');
    const maxActionChannel = await find.evaluate(el => {
      const style = getComputedStyle(el);
      const paint = style.backgroundImage === 'none' ? style.backgroundColor : style.backgroundImage;
      const stops = [...paint.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)];
      return stops.length ? Math.max(...stops.flatMap(stop => stop.slice(1).map(Number))) : Infinity;
    });
    expect(maxActionChannel).toBeLessThan(90); // White text on graphite.
    for (const control of [request, learn, find]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await control.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await find.click();
    await expect(page).toHaveURL(/\/teachers\/?$/);
    await expect(page.locator('a.tutor-card').first()).toBeVisible();
  });

  test('графитовые действия, стеклянные фильтры и единый размер действий', async ({ page }) => {
    const white = 'rgb(255, 255, 255)';
    await page.goto('/');
    const action = async (control: import('@playwright/test').Locator) => {
      await expect(control).toBeVisible();
      await expect(control).toHaveCSS('color', white);
      const style = await control.evaluate(el => {
        const css = getComputedStyle(el);
        const paint = css.backgroundImage === 'none' ? css.backgroundColor : css.backgroundImage;
        const stops = [...paint.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)];
        return { height: (el as HTMLElement).offsetHeight, font: parseFloat(css.fontSize),
          radius: parseFloat(css.borderRadius), weight: css.fontWeight,
          channel: stops.length ? Math.max(...stops.flatMap(stop => stop.slice(1).map(Number))) : Infinity };
      });
      expect(style.height).toBeGreaterThanOrEqual(44);
      expect(style.font / style.height).toBeCloseTo(16 / 44, 2);
      expect(style.radius).toBeGreaterThanOrEqual(style.height / 2);
      expect(style.channel).toBeLessThan(90);
      return style;
    };
    const signIn = await action(page.locator('.trh-actions .btn'));
    await page.goto('/teachers/');
    const card = page.locator('a.tutor-card').filter({ has: page.locator('.rt') }).first();
    const price = card.locator('.trh-price');
    await expect(price).toHaveText(/(?:\d[\d\s]*₽|Бесплатно).*минут/);
    await expect(price).toHaveCSS('color', 'rgb(36, 36, 40)');
    expect(Number(await price.evaluate(el => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
    await expect(card.locator('.trh-card-reviews .rt')).toBeVisible();
    const filter = page.getByRole('button', { name: 'Фильтры', exact: true });
    const sort = page.locator('button[title="Сортировка"]');
    const iconStyles = [];
    for (const iconButton of [filter, sort]) {
      await expect(iconButton).toHaveText('');
      iconStyles.push(await iconButton.evaluate(el => {
        const style = getComputedStyle(el);
        return { width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight,
          radius: parseFloat(style.borderRadius), material: style.backgroundImage, color: style.backgroundColor };
      }));
    }
    expect(iconStyles[1]).toEqual(iconStyles[0]);
    expect(iconStyles[0].height).toBeGreaterThanOrEqual(44);
    expect(iconStyles[0].width).toBe(iconStyles[0].height);
    expect(iconStyles[0].radius).toBeGreaterThanOrEqual(iconStyles[0].height / 2);
    expect(iconStyles[0].color).not.toBe(white);
    await filter.click();
    const dialog = page.getByRole('dialog', { name: 'Фильтры' });
    const all = dialog.getByRole('button', { name: 'Все предметы', exact: true });
    await expect(all).toBeVisible();
    await expect(all).not.toHaveCSS('text-decoration-line', 'underline');
    const subject = dialog.getByRole('button', { name: 'Английский язык', exact: true });
    await subject.click();
    await expect(subject).toHaveAttribute('aria-pressed', 'true');
    const apply = dialog.getByRole('button', { name: 'Применить', exact: true });
    const applied = await action(apply);
    expect(applied.weight).toBe(signIn.weight);
    await apply.click();
    await expect(dialog).not.toBeVisible();
    const field = page.getByRole('searchbox');
    await field.fill('Екатерина');
    await field.press('Enter');
    await expect(page).toHaveURL(/query=/);
    await expect(page.locator('.tutor-card').first()).toContainText('Екатерина');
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

  test('размеры заголовков: 28/24 у страницы, 26/23 у раздела', async ({ page }) => {
    const phone = isPhone(page);
    for (const url of ['/teachers/', '/help/', '/legal/terms/', '/login']) {
      await page.goto(url);
      const h1 = await page.locator('h1').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(h1, `${url} h1`).toBe(phone ? 24 : 28);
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
    await crawl(['/me/lessons', '/me/account', '/me/requests']);
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await login(page, 'tutor');
    await crawl(['/tutor/lessons', '/tutor/finance', '/tutor/profile', '/tutor/schedule']);
    expect(bad).toEqual([]);
    expect(seen.size).toBeGreaterThan(30);
  });
});

test.describe('телефон: шапка, кнопки, анкета', () => {
  test('шапка выровнена по контенту, круглый бургер сохраняет положение при переходе к заявке', async ({ page }) => {
    test.skip(!isPhone(page), 'только телефон');
    for (const url of ['/teachers/', '/help/', '/for-repetitor/']) {
      await page.goto(url);
      await page.waitForTimeout(900);
      const header = await page.locator('header.hdr').first().boundingBox();
      const title = await page.locator('main h1').first().boundingBox();
      expect(Math.round(header!.x), `${url}: левый отступ шапки`).toBe(Math.round(title!.x));
      expect(Math.round(page.viewportSize()!.width - header!.x - header!.width), `${url}: правый отступ шапки`).toBe(Math.round(title!.x));
    }
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto('/');
    const burger = page.getByRole('button', { name: 'Открыть меню' });
    const before = await burger.boundingBox();
    expect(before?.width).toBe(before?.height);
    const signIn = await page.locator('.trh-actions .btn').boundingBox();
    expect(before!.x - signIn!.x - signIn!.width).toBeCloseTo(8, 0);
    const paths = page.getByRole('navigation', { name: 'Помощь с учёбой' });
    const create = paths.getByRole('link', { name: /^Создать заявку/ });
    const learn = paths.getByRole('link', { name: /^Разборы заданий/ });
    await expect(learn).toBeInViewport({ ratio: 1 });
    expect((await create.boundingBox())?.width).toBe((await learn.boundingBox())?.width);
    await expectNoHorizontalScroll(page);
    await create.click();
    await expect(page).toHaveURL(/\/me\/requests\/new/);
    // URL меняется до загрузки формы: на главной ещё видна старая кнопка меню.
    await expect(page.getByRole('heading', { level: 1, name: 'Какая помощь нужна', exact: true })).toBeVisible();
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
