import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('В «Моих заявках» одна стеклянная линза без обводки', async ({page, viewport, baseURL}) => {
  test.skip(!viewport || viewport.width > 760 || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Мобильный локальный демостенд');
  await login(page, 'student');
  await page.getByRole('navigation', {name:'Разделы', exact:true}).getByRole('link', {name:'Профиль', exact:true}).tap();
  await page.getByRole('main').getByRole('link', {name:'Мои заявки', exact:true}).tap();
  const tabs = page.getByRole('main').getByRole('tablist');
  const active = tabs.getByRole('tab', {name:'Активные', exact:true});
  const closed = tabs.getByRole('tab', {name:'Закрытые', exact:true});
  const lens = tabs.locator('.trk-seg-pill');
  const dock = page.getByRole('navigation', {name:'Разделы', exact:true});
  await expect(active).toHaveAttribute('aria-selected', 'true');
  await expect(lens).not.toHaveCSS('backdrop-filter', 'none');
  await expect(lens).not.toHaveCSS('box-shadow', /inset/);
  await expect(lens).toHaveCSS('border-top-width', '0px');
  await expect(dock).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await closed.tap();
  await expect(page).toHaveURL(/[?&]status=closed/);
  await expect(closed).toHaveAttribute('aria-selected', 'true');
  await expect.poll(async () => {
    const [pill, button] = await Promise.all([lens.boundingBox(), closed.boundingBox()]);
    return pill && button ? Math.abs(pill.x - button.x) : Infinity;
  }).toBeLessThan(2);
  await active.focus();
  await page.keyboard.press('ArrowRight');
  await expect(closed).toBeFocused();
  await expect(closed).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({contrast:'more'});
  await expect(lens).toBeHidden();
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
  await expect(closed).toHaveCSS('outline-style', 'solid');
  await expectNoHorizontalScroll(page);
});
