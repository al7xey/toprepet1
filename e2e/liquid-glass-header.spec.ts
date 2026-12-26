import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const header = '.trh-public-nav > header';
const scroll = async (page: Page) => {
  await page.evaluate(() => window.scrollTo({ top: 235, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
};
const compactHeader = (page: Page) => page.evaluate(() => matchMedia('(max-width: 960px)').matches);
const glassRequests = (page: Page) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (/glass-layer[-.]/.test(request.url())) requests.push(request.url());
  });
  return requests;
};

async function expectSurface(nav: Locator) {
  // The actual CSS fallback is a painted gradient, not necessarily a solid
  // background-color. It still provides a rim and a readable interactive layer.
  await expect(nav).toHaveCSS('background-image', /gradient\(/);
  await expect(nav).not.toHaveCSS('box-shadow', 'none');
  const signIn = nav.getByRole('link', { name: 'Войти', exact: true });
  await expect(signIn).toBeVisible();
  expect(await signIn.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return rect.width >= 44 && rect.height >= 44 && element.contains(target);
  })).toBe(true);
}

async function expectDesktopOptics(page: Page, nav: Locator) {
  await expect(nav.locator('canvas')).toHaveCount(0);
  await expect(nav).toHaveCSS('--refraction', 'url(#nav-optics)');
  await expect(page.locator('#nav-optics feImage')).toHaveAttribute('href', /^data:image\/png/);
  const scene = page.locator('.trh-public-nav-slot > svg').first();
  await expect(scene).toHaveAttribute('aria-hidden', 'true');
  await expect(scene).toHaveCSS('pointer-events', 'none');
}

test('Liquid Glass: запасная поверхность читаема и управляется без WebGL2', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      return kind.startsWith('webgl') ? null : Reflect.apply(getContext, this, [kind, ...args]);
    } as typeof getContext;
  });
  await page.goto('/');
  const nav = page.locator(header);
  await expect(nav).toHaveClass(/trh-glass-home/);
  if (await compactHeader(page)) {
    await expect(nav.locator('canvas')).toHaveCount(1, { timeout: 12_000 });
    await expect(nav.locator('[data-glass-host]')).not.toHaveAttribute('data-glass-ready', '', { timeout: 12_000 });
  } else {
    // Desktop displacement uses a 2D map and must not depend on WebGL2.
    await expectDesktopOptics(page, nav);
  }
  await expectSurface(nav);
  await scroll(page);
  await expectSurface(nav);
  await expectNoHorizontalScroll(page);
  await nav.getByRole('link', { name: 'Войти', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/login\/?$/);
  await expect(page.locator(header).getByRole('link', { name: 'Войти', exact: true })).toBeVisible();
  await expect(page.locator(header).locator('canvas')).toHaveCount(0);
});

test('Линза появляется на пункте шапки сразу, центральный пункт открывается нажатием', async ({page,isMobile}) => {
  test.skip(isMobile, 'Наведение мыши');
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/teachers');
  const nav = page.getByRole('navigation', {name:'Разделы сайта',exact:true});
  const middle = nav.getByRole('link', {name:'ИИ-помощник',exact:true});
  await middle.hover();
  await expect.poll(() => middle.evaluate(element => {
    const list = element.closest('nav')!;
    const lens = getComputedStyle(list, '::before');
    const x = new DOMMatrixReadOnly(lens.transform).m41;
    return Math.max(Math.abs(x - (element as HTMLElement).offsetLeft), Math.abs(parseFloat(lens.width) - (element as HTMLElement).offsetWidth));
  })).toBeLessThan(2);
  expect(await nav.evaluate(el => getComputedStyle(el, '::before').transitionProperty)).toBe('opacity');
  await expect(middle).not.toHaveAttribute('data-drag-handle', '');
  await middle.click();
  await expect(page).toHaveURL(/\/assistant\/?$/);
  await expect(page.getByRole('textbox', {name:'Сообщение помощнику'})).toBeVisible();
  await nav.getByRole('link', {name:'Репетиторы',exact:true}).hover();
  const right = (await nav.getByRole('link', {name:'Тесты',exact:true}).boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2, {steps: 12});
  await expect(nav).toHaveAttribute('data-dragging', '');
  await page.mouse.up();
  await expect(page).toHaveURL(/\/learn\/?$/);
});

test('Liquid Glass: при уменьшенном движении остаётся поверхность без движущейся линзы', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const requests = glassRequests(page);
  await page.goto('/');
  const nav = page.locator(header);
  // Wait for the guest session, not only the prerendered header.
  await expect(nav).toHaveClass(/trh-glass-home/);
  await expectSurface(nav);
  await scroll(page);
  await expectSurface(nav);
  await expect(nav.locator('canvas')).toHaveCount(0);
  await expect(nav).not.toHaveCSS('--refraction', 'url(#nav-optics)');
  expect(requests).toEqual([]);
  await nav.getByRole('link', { name: 'Войти', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/login\/?$/);
});

test('Liquid Glass: линза не перехватывает меню и ссылки', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const requests = glassRequests(page);
  await page.goto('/');
  const nav = page.locator(header);
  await expect(nav).toHaveClass(/trh-glass-home/);
  const mobile = await compactHeader(page);
  if (mobile) {
    const canvas = nav.locator('canvas');
    const scene = nav.locator('[data-glass-host]');
    await expect(canvas).toHaveCount(1, { timeout: 12_000 });
    await expect(scene).toHaveAttribute('aria-hidden', 'true');
    await expect(canvas).toHaveCSS('pointer-events', 'none');
    if (await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))) {
      await expect(scene).toHaveAttribute('data-glass-ready', '', { timeout: 12_000 });
    }
  } else {
    await expectDesktopOptics(page, nav);
    expect(requests).toEqual([]);
  }
  const before = (await nav.boundingBox())!;
  await scroll(page);
  expect((await nav.boundingBox())!.y).toBe(before.y);
  await expectNoHorizontalScroll(page);
  if (mobile) {
    const menu = nav.getByRole('button', { name: 'Открыть меню', exact: true });
    await menu.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Меню сайта' });
    await expect(dialog).toBeVisible();
    await expect(nav.locator('canvas')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(menu).toBeFocused();
  } else {
    const link = nav.getByRole('link', { name: 'Репетиторы', exact: true });
    await link.focus();
    await expect(link).toBeFocused();
    expect(await link.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    await link.click();
    await expect(page.getByRole('heading', { name: 'Репетиторы', level: 1 })).toBeVisible();
  }
  await page.locator(header).getByRole('link', { name: 'Войти', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/login\/?$/);
  await expect(page.locator(header).locator('canvas')).toHaveCount(0);
});

test('Liquid Glass: восстановленная сессия ученика не загружает гостевой WebGL', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await login(page, 'student');
  await expect(page.locator('.trk-app')).toBeVisible();
  const requests = glassRequests(page);
  await page.goto('/');
  const nav = page.locator(header);
  const account = nav.getByRole('link', { name: 'Кабинет', exact: true });
  await expect(account).toBeVisible();
  await expect(nav.locator('canvas')).toHaveCount(0);
  if (!await compactHeader(page)) await expectDesktopOptics(page, nav);
  await account.click();
  await expect(page).toHaveURL(/\/me\/lessons\/?$/);
  await expect(page.locator('.trk-app')).toBeVisible();
  expect(requests).toEqual([]);
});
