import { expect, test, type Locator } from '@playwright/test';

test.use({ hasTouch: false, isMobile: false });

async function lensMatches(nav: Locator, link: Locator) {
  const size = await link.evaluate(node => {
    const { offsetWidth, offsetLeft, offsetHeight, offsetTop } = node as HTMLElement;
    return { width: offsetWidth, left: offsetLeft, height: offsetHeight, top: offsetTop };
  });
  await expect.poll(() => nav.evaluate(el => {
    const lens = getComputedStyle(el, '::before');
    return {
      opacity: lens.opacity,
      width: Math.round(parseFloat(lens.width)),
      height: Math.round(parseFloat(lens.height)),
      top: Math.round(new DOMMatrixReadOnly(lens.transform).f),
      left: Math.round(new DOMMatrixReadOnly(lens.transform).e),
    };
  })).toEqual({ opacity: '1', ...size });
}

test('Линза шапки следует за мышью и возвращается к текущей странице', async ({ page }, info) => {
  await page.setViewportSize({ width: info.project.name === 'desktop' ? 1440 : 980, height: 900 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Разделы сайта' });
  const selected = nav.locator('a[aria-current="page"]');
  const next = nav.getByRole('link', { name: 'Репетиторы' });
  await expect(selected).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const positions = () => nav.locator('a').evaluateAll(links => links.map(link => link.getBoundingClientRect().left));
  const initial = await positions();
  await next.hover();
  await lensMatches(nav, next);
  await page.mouse.move(10, 300);
  await expect.poll(() => nav.evaluate(el => parseFloat(getComputedStyle(el, '::before').width))).toBe(0);
  await next.focus();
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(page.getByRole('searchbox')).toBeEnabled();
  await expect(next).toHaveAttribute('aria-current', 'page');
  await lensMatches(nav, next);
  await expect.poll(positions).toEqual(initial);
  await nav.getByRole('link', {name:'Тесты'}).hover();
  await lensMatches(nav, nav.getByRole('link', {name:'Тесты'}));
  await page.mouse.move(10,300);
  await lensMatches(nav, selected);
});

test('В режиме повышенного контраста текущий раздел и фокус различимы без линзы', async ({ page }, info) => {
  await page.setViewportSize({ width: info.project.name === 'desktop' ? 1440 : 980, height: 900 });
  await page.emulateMedia({ contrast: 'more' });
  await page.goto('/teachers/');
  const nav = page.getByRole('navigation', { name: 'Разделы сайта' });
  const current = nav.locator('a[aria-current="page"]');
  await expect(current).toHaveCSS('outline-style', 'solid');
  await expect.poll(() => nav.evaluate(el => getComputedStyle(el, '::before').display)).toBe('none');
  await nav.getByRole('link', { name: 'Репетиторы' }).focus();
  await expect(nav.getByRole('link', { name: 'Репетиторы' })).toHaveCSS('outline-style', 'solid');
});
