import { test, expect } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Демо-данные пользователя и урока');

test('glass public header locally obscures the underlying page, not its own controls', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop header');
  await page.goto('/pricing');
  const header = page.locator('.trh-public-nav > .hdr');
  const material = () => header.evaluate(el => {
    const css = getComputedStyle(el);
    return { bg: css.backgroundImage, filter: css.backdropFilter, foreground: css.filter };
  });
  await expect(header).toBeVisible();
  const atTop = await material();
  await page.evaluate(() => window.scrollBy(0, 145));
  await expect(header).toHaveAttribute('data-scrolled', '');
  await expect.poll(async () => (await material()).filter).toContain('blur(26px)');
  const scrolled = await material();
  expect(scrolled.bg).toContain('0.72');
  expect(scrolled.bg).toContain('0.62');
  expect(scrolled.foreground).toBe('none');
  await page.evaluate(() => scrollTo(0, 0));
  await expect(header).not.toHaveAttribute('data-scrolled', '');
  await expect.poll(material).toEqual(atTop);
  await header.getByRole('link', { name: 'Репетиторы', exact: true }).click();
  await expect(page).toHaveURL(/\/teachers/);
});

for (const viewport of [{width:320,height:640},{width:390,height:844},{width:667,height:375}]) {
  test.describe(`Отправка обращения над панелью — ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch:true, isMobile:true });
    test('form scroll is clipped above the dock; keyboard focus and click reach submit', async ({ page, browserName }, info) => {
      test.skip(info.project.name !== 'desktop', 'размер задан сценарием');
      await login(page, 'student');
      await page.goto('/me/lessons/l-7/problem');
      const field = page.getByRole('textbox', { name: 'Подробности' });
      const button = page.getByRole('button', { name: 'Отправить обращение' });
      await expect(field).toBeVisible();
      const main = page.locator('.trk-task-viewport .trh-main');
      const dock = page.locator('.trk-app > .trk-tabbar');
      await expect(main).toHaveCSS('overflow-y', 'auto');
      const separation = () => page.evaluate(() => document.querySelector('.trk-task-viewport .trh-main')!.getBoundingClientRect().bottom <= document.querySelector('.trk-app > .trk-tabbar')!.getBoundingClientRect().top);
      expect(await separation()).toBe(true);
      await page.getByRole('button', { name: 'Репетитор не пришёл' }).click();
      await field.fill('Пятнадцать минут ждали подключения к занятию.');
      await field.press('Tab');
      await expect(button).toBeFocused();
      await button.scrollIntoViewIfNeeded();
      await expect.poll(() => button.evaluate(el => {
        const box = el.getBoundingClientRect();
        const dockRect = document.querySelector('.trk-app > .trk-tabbar')!.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
        return box.bottom <= dockRect.top + .1 && box.top >= 0 && !!hit && el.contains(hit);
      })).toBe(true);
      await expectNoHorizontalScroll(page);
      if(process.env.GLASS_SCROLL_EVIDENCE) await page.screenshot({path:process.env.GLASS_SCROLL_EVIDENCE + '/problem-dock-after-scroll-' + viewport.width + '-' + browserName + '.png'});
      await button.click();
      await expect(page).toHaveURL(/\/me\/disputes\//);
      await expect(dock).toBeVisible();
    });
  });
}

test('compact dock and lesson switcher are opaque matte, with a visible high contrast fallback', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'размер задан сценарием');
  await page.setViewportSize({ width:390, height:844 });
  await login(page, 'student');
  await page.goto('/me/lessons');
  const dock = page.locator('.trk-tabbar');
  const segment = page.locator('.trk-tabs.trk-seg').first();
  await expect(segment).toBeVisible();
  const dockPill=dock.locator('.tabpill'), segmentPill=segment.locator('.trk-seg-pill');
  for(const [surface,fill] of [[dock,'rgb(255, 255, 255)'],[segment,'rgb(244, 244, 244)'],[dockPill,'rgb(48, 49, 57)'],[segmentPill,'rgb(255, 255, 255)']] as const){
    await expect(surface).toBeVisible();
    await expect(surface).toHaveCSS('background-color',fill);
    await expect(surface).toHaveCSS('background-image','none');
    await expect(surface).toHaveCSS('backdrop-filter','none');
  }
  await expect(dock.locator('#compact-dock-optics')).toHaveCount(0);
  const tabs=dock.getByRole('link');
  await expect(tabs).toHaveCount(5);
  expect(await tabs.evaluateAll(els=>els.every(el=>{const box=el.getBoundingClientRect();return box.width>=43.9&&box.height>=43.9;}))).toBe(true);
  await expect(dock.locator('a[aria-current="page"]')).toHaveCount(1);
  await dock.getByRole('link', {name:/Чаты/}).click();
  await expect(page).toHaveURL(/\/me\/chats$/);
  await expect(dock.locator('a[aria-current="page"]')).toHaveAttribute('href','/me/chats');
  await page.emulateMedia({contrast:'more'});
  await expect.poll(() => dock.evaluate(el => getComputedStyle(el).backgroundImage)).toBe('none');
  await expect.poll(() => dock.evaluate(el => getComputedStyle(el).backdropFilter)).toBe('none');
  await expect(dock.locator('a[aria-current=page]')).toHaveCSS('outline-style','solid');
});
