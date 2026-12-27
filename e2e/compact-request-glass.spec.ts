import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('В «Моих заявках» один матовый выбранный сегмент и непрозрачная нижняя панель', async ({page, viewport, baseURL}) => {
  test.skip(!viewport || viewport.width > 760 || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Мобильный локальный демостенд');
  await login(page, 'student');
  await page.getByRole('navigation', {name:'Разделы', exact:true}).getByRole('link', {name:'Профиль', exact:true}).tap();
  await page.getByRole('main').getByRole('link', {name:'Мои заявки', exact:true}).tap();
  const tabs = page.getByRole('main').getByRole('tablist');
  const active = tabs.getByRole('tab', {name:'Текущие', exact:true});
  const closed = tabs.getByRole('tab', {name:'Закрытые', exact:true});
  const lens = tabs.locator('.trk-seg-pill');
  const dock = page.getByRole('navigation', {name:'Разделы', exact:true});
  await expect(active).toHaveAttribute('aria-selected', 'true');
  await expect(tabs).toHaveCSS('background-color','rgb(244, 244, 244)');
  for (const surface of [lens,dock]) {
    await expect(surface).toHaveCSS('background-color','rgb(255, 255, 255)');
    await expect(surface).toHaveCSS('background-image','none');
    await expect(surface).toHaveCSS('backdrop-filter','none');
    await expect(surface).toHaveCSS('border-top-style','solid');
  }
  await expect(lens).not.toHaveCSS('box-shadow', /inset/);
  await expect(dock.locator('.tabpill')).toHaveCSS('background-color','rgb(48, 49, 57)');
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
