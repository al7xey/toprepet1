import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const alignmentError = (lens: Locator, selected: Locator) => Promise.all([lens.boundingBox(), selected.boundingBox()]).then(([a,b]) =>
  !a || !b ? Infinity : Math.max(Math.abs(a.x-b.x), Math.abs(a.width-b.width)));

for (const role of ['student', 'tutor'] as const) {
  test(`Матовый индикатор виден и следует выбранному разделу: ${role}`, async ({ page, viewport, baseURL }, info) => {
    test.skip(!viewport || viewport.width > 760 || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Мобильный локальный демостенд');
    const origin = new URL(baseURL!).origin;
    await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
    await login(page, role);
    await page.goto(role === 'student' ? '/me/lessons' : '/tutor/lessons');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const tabs = page.getByRole('main').getByRole('tablist');
    const upcoming = tabs.getByRole('tab', {name:'Предстоящие', exact:true});
    const past = tabs.getByRole('tab', {name:'Прошедшие', exact:true});
    const dock = page.getByRole('navigation', {name:'Разделы',exact:true});
    const lens = tabs.locator('.trk-seg-pill');
    await expect(upcoming).toHaveAttribute('aria-selected','true');
    await expect(past).toBeInViewport({ratio:1});
    const materials = await page.locator('main [role=tablist], main .trk-seg-pill, .trk-tabbar, .trk-tabbar .tabpill').evaluateAll(nodes =>
      nodes.map(node => {
        const s=getComputedStyle(node);
        return [s.backgroundColor,s.backgroundImage,s.backdropFilter || s.getPropertyValue('-webkit-backdrop-filter')];
      }));
    expect(materials).toEqual([
      ['rgb(244, 244, 244)','none','none'],
      ['rgb(255, 255, 255)','none','none'],
      ['rgb(255, 255, 255)','none','none'],
      ['rgb(48, 49, 57)','none','none'],
    ]);
    await expect(dock.locator('#compact-dock-optics')).toHaveCount(0);
    await expect.poll(() => alignmentError(lens,upcoming)).toBeLessThan(2);
    const shot = async (label:string) => {
      if (process.env.TOPREPET_GLASS_PROOF) await page.screenshot({path:`${process.env.TOPREPET_GLASS_PROOF}/after-${role}-${info.project.name}-${label}.png`});
    };
    await page.evaluate(() => document.fonts.ready);
    await shot('upcoming');
    await past.tap();
    await expect(page).toHaveURL(/[?&]scope=past/);
    await expect(past).toHaveAttribute('aria-selected','true');
    await expect.poll(() => alignmentError(lens,past)).toBeLessThan(2);
    await shot('past');
    const other = dock.locator('a:not([aria-current])').last();
    const href = await other.getAttribute('href');
    await other.tap();
    await expect(page).toHaveURL(url => url.pathname === href);
    await expect.poll(() => alignmentError(page.locator('.trk-tabbar .tabpill'), page.locator('.trk-tabbar a[aria-current="page"]'))).toBeLessThan(2);
    await expectNoHorizontalScroll(page);
  });
}

test('Переключатель знакомства показывает состояние без изменения размеров', async ({page, viewport, baseURL}) => {
  test.skip(!viewport || viewport.width>760 || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !!process.env.E2E_API_URL,'Мобильный локальный демостенд');
  await login(page,'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const input = page.getByRole('switch', {name:/Бесплатное знакомство/});
  const track = page.locator('.trk-switch-row .switch');
  const wasChecked = await input.isChecked();
  const origin = await track.boundingBox();
  const before = await track.evaluate(el=>getComputedStyle(el,'::after').transform);
  await expect(track).toHaveCSS('backdrop-filter','none');
  await expect(track).toHaveCSS('background-image','none');
  const oldColor=await track.evaluate(el=>getComputedStyle(el).backgroundColor);
  await track.tap();
  await expect(input).toHaveAttribute('aria-checked',String(!wasChecked));
  await expect.poll(()=>track.evaluate(el=>getComputedStyle(el,'::after').transform)).not.toBe(before);
  await expect(track).not.toHaveCSS('background-color',oldColor);
  expect(await track.boundingBox()).toEqual(origin);
});
