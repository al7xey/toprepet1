import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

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

    test('TRD-411/425/426: поиск и все быстрые действия видимы без наложений', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Пять профилей заданы явно');
      await page.goto('/');
      const hero = page.getByRole('region', { name: 'Найдите своего репетитора' });
      const heading = hero.getByRole('heading', { level: 1 });
      const form = hero.locator('.sky-search');
      const search = form.getByRole('searchbox');
      const submit = form.getByRole('button', { name: 'Найти репетитора' });
      const shortcuts = hero.getByRole('navigation', { name: 'Помощь с учёбой' });
      const actions = [
        shortcuts.getByRole('link', { name: /^Создать заявку/ }),
        shortcuts.getByRole('link', { name: /^ИИ-помощник/ }),
        shortcuts.getByRole('link', { name: /^Разборы заданий/ }),
      ];
      for (const target of [search, submit, ...actions]) await fullTarget(target);
      await expect(actions[0]).toHaveAttribute('href', '/me/requests/new');
      await expect(actions[1]).toHaveAttribute('href', '/assistant');
      await expect(actions[2]).toHaveAttribute('href', '/learn');
      const [title, searchBox, actionsBox] = await Promise.all([
        heading.boundingBox(), form.boundingBox(), shortcuts.boundingBox(),
      ]);
      expect(title!.y + title!.height).toBeLessThan(searchBox!.y);
      expect(searchBox!.y + searchBox!.height).toBeLessThan(actionsBox!.y);
      const boxes = await Promise.all(actions.map(target => target.boundingBox()));
      if (viewport.width >= 1024) {
        expect(searchBox!.x).toBeCloseTo(actionsBox!.x, 0);
        expect(searchBox!.width).toBeGreaterThanOrEqual(actionsBox!.width - 1);
        for (let i = 1; i < boxes.length; i++) {
          expect(boxes[i]!.y).toBeCloseTo(boxes[i - 1]!.y, 0);
          expect(boxes[i]!.x).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width - 1);
        }
      } else {
        for (let i = 1; i < boxes.length; i++) {
          expect(boxes[i]!.x).toBeCloseTo(boxes[i - 1]!.x, 0);
          expect(boxes[i]!.width).toBeCloseTo(boxes[i - 1]!.width, 0);
          expect(boxes[i]!.y).toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.height);
        }
      }
      await page.keyboard.press('Tab');
      await search.focus();
      await expect(search).toBeFocused();
      await expect(form).toHaveCSS('outline-style', 'solid');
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
        const gap = right!.x - left!.x - left!.width;
        expect(gap).toBeGreaterThanOrEqual(16);
        expect(gap).toBeLessThanOrEqual(24);
        const gridGap = await page.locator('.trh-grid').evaluate(el => parseFloat(getComputedStyle(el).columnGap));
        expect(gap).toBeCloseTo(gridGap, 0);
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
