import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('главная: знакомство сохраняет условие', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Бесплатное знакомство', exact: true }).click();
  await expect(page).toHaveURL(/intro=1/);
  await expect(page.locator('a.tc').first()).toBeVisible();
});

test('публичные CTA соответствуют роли пользователя', async ({ page }) => {
  for (const role of ['student', 'tutor', 'admin'] as const) {
    await login(page, role);
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Создать заявку', exact: true })).toHaveCount(role === 'student' ? 2 : 0);
    await page.goto('/for-repetitor');
    await expect(page.getByRole('link', { name: 'Создать анкету', exact: true })).toHaveCount(0);
    await expect(page.locator('main a[href="/signup?role=tutor"]')).toHaveCount(0);
    await page.locator('main .trh-cta').click();
    await expect(page).toHaveURL(role === 'student' ? /\/me\/lessons/ : role === 'tutor' ? /\/tutor\/lessons/ : /\/admin\/disputes/);
    await logout(page);
  }
});

test('главная: шаги появляются при прокрутке, заголовки остаются неподвижными', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const steps = page.locator('#how .trh-steps > li');
  for (const step of await steps.all()) {
    await step.scrollIntoViewIfNeeded();
    await expect(step.locator(':scope > i')).toHaveCSS('animation-name', 'trk-number-reveal');
  }
  const heading = page.getByRole('heading', { name: 'Познакомьтесь до первого занятия', exact: true });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toHaveCSS('opacity', '1');
  const animations = await heading.evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (node.getAnimations().some((animation) => animation.playState === 'running')) return true;
    }
    return false;
  });
  expect(animations).toBe(false);
  const request = page.getByRole('region', { name: 'Расскажите, какая помощь нужна' });
  await expect(request.getByRole('link', { name: 'Создать заявку' })).toHaveAttribute('href', /\/me\/requests\/new$/);
  const faq = page.getByRole('region', { name: 'Вопросы и ответы' });
  const tutors = page.getByRole('region', { name: 'Вы преподаёте?' });
  await expect(tutors.getByRole('link', { name: 'Условия для репетиторов' })).toBeVisible();
  expect((await request.boundingBox())!.y).toBeLessThan((await faq.boundingBox())!.y);
  expect((await faq.boundingBox())!.y).toBeLessThan((await tutors.boundingBox())!.y);
  // На телефоне кнопки этих блоков по центру; на компьютере блоки разложены колонками с кнопкой у текста.
  for (const section of page.viewportSize()!.width <= 760 ? [request, tutors, page.locator('.trh-intro')] : []) {
    const bounds = (await section.boundingBox())!;
    const button = (await section.locator('.btn').boundingBox())!;
    expect(Math.abs(bounds.x + bounds.width / 2 - button.x - button.width / 2)).toBeLessThan(2);
  }
  await expectNoHorizontalScroll(page);
});

for (const width of [320, 768, 1440]) {
  test(`визуальная композиция главной: ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'ширины задаются явно');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    // После загрузки страница заменяет заранее отрисованную разметку: ждём, пока она успокоится.
    await page.waitForLoadState('networkidle');
    const trust = page.locator('.p-home-trust');
    await trust.scrollIntoViewIfNeeded();
    await expect(trust.getByRole('heading')).toHaveText('Проверяем документы репетиторов');
    await expect(trust.locator('img')).toHaveCount(1);
    const bounds = await trust.evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return box.left >= -1 && box.right <= innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1;
    }));
    expect(bounds.every(Boolean)).toBe(true);
    await expectNoHorizontalScroll(page);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`home-${width}.png`), fullPage: true });
  });
}

test('перезагрузка и переход между страницами возвращают верх документа', async ({ page }) => {
  await page.goto('/teachers/');
  await expect(page.locator('.tutor-card').first()).toBeVisible();
  const scroll = () => page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollTo({ top: 350, behavior: 'instant' }));
  await expect.poll(scroll).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Топ репеты' })).toBeVisible();
  await expect.poll(scroll).toBe(0);
  const card = page.locator('.tutor-card').last();
  await card.scrollIntoViewIfNeeded();
  await expect.poll(scroll).toBeGreaterThan(0);
  await card.click();
  await expect(page).toHaveURL(/teachers\/[^/]+/);
  await expect.poll(scroll).toBe(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Топ репеты' })).toBeVisible();
  await expect.poll(scroll).toBe(0);
});


test('мобильные шапки: компактные заголовки и единый отступ до поиска', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'student');
  const positions: number[] = [];
  const gaps: number[] = [];
  for (const route of ['/teachers/', '/me/chats', '/me/lessons', '/me/notifications', '/me/account']) {
    await page.goto(route, { waitUntil: 'networkidle' });
    const heading = page.locator('.trk-pagehead').first();
    await expect(heading.locator('h1')).toHaveCSS('font-size', '24px');
    await expect(heading.locator('.trk-pagehead-avatar')).toHaveCount(0);
    await expect(heading).toBeVisible();
    const box = (await heading.boundingBox())!;
    const title = (await heading.locator('h1').boundingBox())!;
    positions.push(title.y);
    const menuAvatar = page.locator('.trk-tabbar .tab .avatar');
    const profileTab = page.locator('.trk-tabbar .tab:has(.avatar)');
    const active = await profileTab.getAttribute('aria-current') === 'page';
    await expect(menuAvatar).toHaveCSS('outline-style', active ? 'solid' : 'none');
    if (route === '/teachers/' || route === '/me/chats') {
      const search = (await page.getByRole('searchbox').boundingBox())!;
      const surface = (await page.locator('.trk-search').boundingBox())!;
      expect(search.y).toBeGreaterThanOrEqual(surface.y);
      gaps.push(surface.y - box.y - box.height);
    }
  }
  expect(positions.every((top) => Math.abs(top - positions[0]) < 1)).toBe(true);
  // TRD-411: от шапки страницы до поиска — шаг --s5. Не вычисляем
  // эталон из CSS: регрессия общего токена должна уронить оба замера.
  expect(gaps).toEqual([24, 24]);
});
