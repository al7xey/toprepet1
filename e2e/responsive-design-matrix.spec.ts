import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const sizes = [
  { width: 320, height: 568 }, { width: 390, height: 844 },
  { width: 768, height: 900 }, { width: 1024, height: 900 },
  { width: 1440, height: 900 },
] as const;

async function fullTarget(target: Locator) {
  await expect(target).toBeVisible();
  const bounds = await target.boundingBox();
  expect(bounds, 'Цель действия должна иметь видимые границы').not.toBeNull();
  expect(bounds!.width).toBeGreaterThanOrEqual(44);
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
}

async function heading(page: Page, name: string) {
  const title = page.getByRole('heading', { name, exact: true, level: 1 });
  await expect(title).toBeVisible({ timeout: 15_000 });
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expectNoHorizontalScroll(page);
}

for (const viewport of sizes) {
  test.describe(`читабельность и цели · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });

    test('TRD-411/425/426: поиск и три пути читаются и не перекрываются', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Пять профилей заданы явно');
      await page.goto('/');
      const hero = page.getByRole('region', { name: /Найдите своего/ });
      const search = hero.getByRole('search');
      const pathLinks = hero.getByRole('navigation', { name: 'Помощь с учёбой' }).getByRole('link');
      await expect(pathLinks).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
      for (const target of [search.getByRole('button', { name: 'Найти репетитора' }), ...await pathLinks.all()]) {
        await fullTarget(target);
        // Long labels can wrap, but must remain inside their clickable card.
        expect(await target.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      }
      const [request, assistant, learn] = await Promise.all(
        [0, 1, 2].map(index => pathLinks.nth(index).boundingBox()),
      );
      const find = (await search.boundingBox())!;
      expect(request!.x).toBeCloseTo(assistant!.x, 0);
      expect(assistant!.x).toBeCloseTo(learn!.x, 0);
      expect(request!.width).toBeCloseTo(learn!.width, 0);
      const firstGap = assistant!.y - request!.y - request!.height;
      const secondGap = learn!.y - assistant!.y - assistant!.height;
      expect(firstGap).toBeGreaterThanOrEqual(4);
      expect(firstGap).toBeCloseTo(secondGap, 0);
      if (viewport.width >= 961) expect(request!.x).toBeGreaterThan(find.x + find.width);
      else expect(request!.y).toBeGreaterThan(find.y + find.height);
      await expectNoHorizontalScroll(page);
    });

    test('TRD-138: карточки каталога: сравнимые колонки только при достаточной ширине', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Пять профилей заданы явно');
      await page.goto('/teachers/');
      const cards = page.locator('a.tutor-card');
      const [first, second] = [cards.nth(0), cards.nth(1)];
      await expect(first).toBeVisible();
      await expect(second).toBeVisible();
      const [left, right] = await Promise.all([first.boundingBox(), second.boundingBox()]);
      expect(left!.width).toBeCloseTo(right!.width, 0);
      if (viewport.width >= 1024) {
        expect(left!.y).toBeCloseTo(right!.y, 0);
        expect(right!.x - left!.x - left!.width).toBeCloseTo(16, 0);
        const [leftPrice, rightPrice] = await Promise.all([
          first.locator('.trh-price').boundingBox(), second.locator('.trh-price').boundingBox(),
        ]);
        expect(leftPrice!.y + leftPrice!.height).toBeCloseTo(rightPrice!.y + rightPrice!.height, 0);
      } else {
        expect(left!.x).toBeCloseTo(right!.x, 0);
        expect(right!.y).toBeGreaterThan(left!.y + left!.height);
      }
      for (const card of [first, second]) {
        await expect(card.locator('.tutor-card-subject')).toBeVisible();
        await expect(card.locator('.trh-price')).toBeVisible();
      }
      const href = await second.getAttribute('href');
      await second.click();
      await expect(page).toHaveURL(url => url.pathname === href);
      await expectNoHorizontalScroll(page);
    });

    test('TRD-242/246/424/426: собеседник и кнопки переписки не обрезаются', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Пять профилей заданы явно');
      await login(page, 'student', 'demo', 15_000);
      await page.goto('/me/chats/c-1');
      const log = page.getByRole('log', { name: /Екатерина Морозова/ });
      await expect(log).toBeVisible();
      const pane = page.locator('.tg-head-reports');
      const name = pane.locator('.tg-head-text b');
      await expect(name).toHaveText('Екатерина Морозова');
      expect(await name.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1);
      }), 'Всё имя должно быть напечатано внутри шапки').toBe(true);

      await log.evaluate(el => { el.scrollTop = 0; });
      const firstMessage = log.locator('.tg-day, .tg-msg').first();
      await expect(firstMessage).toBeVisible();
      await expect.poll(async () => {
        const [frame, first] = await Promise.all([pane.boundingBox(), firstMessage.boundingBox()]);
        return !!frame && !!first && first.y >= frame.y + frame.height;
      }, { message: 'Шапка не должна перекрывать начало переписки' }).toBe(true);

      const attach = page.getByRole('button', { name: 'Прикрепить фото' });
      const send = page.getByRole('button', { name: 'Отправить', exact: true });
      const input = page.getByRole('textbox', { name: 'Сообщение' });
      for (const target of [attach, send, input, pane.getByRole('link', { name: 'Назад к списку' }), pane.getByRole('button', { name: 'Пожаловаться на диалог' })]) {
        await fullTarget(target);
      }
      const [left, field, right] = await Promise.all([attach.boundingBox(), input.boundingBox(), send.boundingBox()]);
      expect(left!.x + left!.width).toBeLessThan(field!.x);
      expect(field!.x + field!.width).toBeLessThan(right!.x);
      await input.fill(`Проверка геометрии на ${viewport.width} px`);
      await expect(send).toBeEnabled();
      await page.keyboard.press('Tab');
      await expect(send).toBeFocused();
      await expect(send).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Shift+Tab');
      await expect(input).toBeFocused();
      await expectNoHorizontalScroll(page);
    });

    test('TRD-411/425: читаемые заголовки и формы репетитора и администратора', async ({ browser, page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Пять профилей заданы явно');
      await login(page, 'tutor', 'demo', 15_000);
      await page.goto('/tutor/schedule');
      await heading(page, 'Расписание');
      const baseURL = new URL(page.url()).origin;
      const other = await browser.newContext({ baseURL, viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
      try {
        const admin = await other.newPage();
        await login(admin, 'admin', 'demo', 15_000);
        await admin.goto('/admin/profiles');
        await heading(admin, 'Анкеты репетиторов');
        const search = admin.getByRole('searchbox');
        await search.fill('нет такой анкеты');
        const reset = admin.getByRole('button', { name: 'Показать все анкеты' });
        await expect(reset).toBeVisible({ timeout: 15_000 });
        await reset.click();
        await expect(search).toHaveValue('');
        await expectNoHorizontalScroll(admin);
      } finally {
        await other.close();
      }
    });
  });
}
