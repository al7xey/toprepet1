import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const desktopMatrix = [
  { width: 320, height: 568 },
  { width: 667, height: 360 },
  { width: 1100, height: 480 },
  { width: 1440, height: 900 },
];

for (const viewport of desktopMatrix) {
  test(`ИИ-чат ${viewport.width}×${viewport.height}: шапка, текст, поле и история не перекрываются`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Матрица размеров с локальными демо-ответами.');
    await page.setViewportSize(viewport);
    await login(page, 'student');
    await page.goto('/me/chats/assistant');
    const input = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
    await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
    await input.fill('Как найти репетитора по математике?');
    const submit = page.getByRole('button', { name: 'Отправить', exact: true });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.locator('.as-thread .tg-text')).toHaveCount(3);
    await input.fill(Array.from({ length: 14 }, (_, i) => `Строка длинного черновика ${i + 1}`).join('\n'));
    const head = await page.locator('.as-head').boundingBox();
    const log = await page.locator('.as-thread').boundingBox();
    const composer = await page.locator('.as-compose').boundingBox();
    expect(head && log && composer).toBeTruthy();
    expect(log!.y - (head!.y + head!.height)).toBeGreaterThanOrEqual(6);
    expect(composer!.y - (log!.y + log!.height)).toBeGreaterThanOrEqual(6);
    expect(log!.height).toBeGreaterThanOrEqual(100);
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(viewport.height + 1);
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
    const history = page.getByRole('complementary', { name: 'История ИИ-помощника' });
    const row = history.getByRole('button', { name: 'Математика', exact: true });
    await expect(row).toBeVisible();
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeInViewport({ ratio: 0.95 });
    const item = (await row.boundingBox())!;
    expect(item.y).toBeGreaterThanOrEqual(0);
    expect(item.y + item.height).toBeLessThanOrEqual(viewport.height + 1);
    await row.click();
  });
}

for (const width of [320,390,768,1440]) {
  test(`Админ-меню ${width}px: действия целиком внутри экрана после переноса заголовка`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Матрица размеров с тестовым администратором.');
    await page.setViewportSize({ width, height: 568 });
    await login(page, 'admin');
    for (const route of ['/admin/cancellations', '/admin/profiles']) {
      await page.goto(route);
      await page.locator('.trk-admin-tools summary').click();
      const menu = page.locator('.trk-admin-tools details[open] .trh-drop-menu');
      await expect(menu.getByRole('button', { name: 'Выйти' })).toBeVisible();
      const size = await page.evaluate(() => document.documentElement.clientWidth);
      for (const item of await menu.locator('a:visible,button:visible').all()) {
        const rect = (await item.boundingBox())!;
        expect(rect.x).toBeGreaterThanOrEqual(8);
        expect(rect.x + rect.width).toBeLessThanOrEqual(size - 8);
        expect(rect.y + rect.height).toBeLessThanOrEqual(568);
        expect(await item.evaluate(n => {
          const r = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })).toBe(true);
      }
    }
  });
}

test('ИИ-чат при экранной клавиатуре: длинный черновик не закрывает историю и отправку', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Имитация visualViewport без физического телефона.');
  await page.setViewportSize({ width: 320, height: 450 });
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const input = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect(page.locator('.as-thread .tg-text').first()).toBeVisible();
  await input.fill('Пример строки черновика\n'.repeat(14));
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, get: () => 270 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.tg-main')).toHaveClass(/as-keyboard-open/);
  const thread = (await page.locator('.as-thread').boundingBox())!;
  const button = (await page.getByRole('button', { name: 'Отправить', exact: true }).boundingBox())!;
  const header = (await page.locator('.as-head').boundingBox())!;
  expect(thread.y).toBeGreaterThan(header.y + header.height);
  expect(thread.height).toBeGreaterThanOrEqual(44);
  expect(button.y).toBeGreaterThanOrEqual(thread.y + thread.height);
  expect(button.y + button.height).toBeLessThanOrEqual(270);
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).focus();
  await expect(page.locator('.tg-main')).not.toHaveClass(/as-keyboard-open/);
});

test('Поиск по истории ИИ: последние результаты можно прокрутить выше экранной клавиатуры', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Имитация visualViewport с локальными демо-данными.');
  const keyboardTop = 211;
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  await page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' }).fill('Как найти репетитора по математике?');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(3);
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const thread = state.assistant.threads.find((item: { userId: string }) => item.userId === state.sessionUserId);
    for (let i = 1; i <= 5; i++) state.assistant.threads.push({
      ...thread,
      id: `history-audit-${i}`,
      title: `Математика, пример ${i}`,
      updatedAt: new Date(Date.parse(thread.updatedAt) - 60_000 * i).toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  const opener = page.getByRole('button', { name: 'История разговоров с ИИ-помощником' });
  await opener.click();
  const search = page.getByRole('searchbox', { name: 'Поиск по истории' });
  await search.fill('Мат');
  const results = page.locator('.as-history-scroll');
  const last = results.getByRole('button', { name: 'Математика, пример 5', exact: true });
  await expect(last).toBeVisible();
  await page.evaluate(top => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, get: () => top });
    viewport.dispatchEvent(new Event('resize'));
  }, keyboardTop);
  await expect.poll(async () => {
    const bounds = await results.boundingBox();
    return bounds ? bounds.y + bounds.height : Infinity;
  }).toBeLessThanOrEqual(keyboardTop);
  await expect(search).toBeFocused();
  await results.evaluate(node => { node.scrollTop = node.scrollHeight; });
  const [button, viewport] = await Promise.all([last.boundingBox(), results.boundingBox()]);
  expect(button!.y).toBeGreaterThanOrEqual(viewport!.y - 1);
  expect(button!.y + button!.height).toBeLessThan(keyboardTop);
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(page.locator('.tg-main')).not.toHaveClass(/as-keyboard-open/);
});

test('Шапка истории ИИ: короткое действие не вытесняет заголовок на узком экране', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || Boolean(process.env.E2E_API_URL), 'Изолированное локальное демо.');
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  const heading = page.getByRole('heading', { name: 'История ИИ-помощника' });
  const close = page.getByRole('button', { name: 'Закрыть историю' });
  const container = page.locator('.as-history-head');
  const [headBox, closeBox, containerBox] = await Promise.all([
    heading.boundingBox(), close.boundingBox(), container.boundingBox(),
  ]);
  expect(closeBox!.width).toBeLessThan(containerBox!.width / 2);
  expect(closeBox!.height).toBeGreaterThanOrEqual(44);
  expect(headBox!.x + headBox!.width).toBeLessThan(closeBox!.x);
  const lines = await heading.evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter(rect => rect.width > 0).length;
  });
  expect(lines).toBe(1);
  await close.click();
  await expect(page.getByRole('button', { name: 'История разговоров с ИИ-помощником' })).toBeFocused();
});
