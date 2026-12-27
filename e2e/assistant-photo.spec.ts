import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import { expandAssistantOverview } from './assistant-entry-helper';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const sample = process.env.E2E_ASSISTANT_IMAGE;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(!sample || !local.test(process.env.E2E_API_URL ?? ''), 'Нужны локальный Django, фоновый процесс и синтетическая задача.');
test.beforeEach(async ({ baseURL }) => {
  test.skip(!local.test(baseURL ?? ''), 'Фото-тест разрешён только на локальном стенде');
});

const blank = (page: Page, color: string) => page.evaluate((fill) => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL().split(',')[1];
}, color);

async function openFreshConversation(page: Page) {
  const history = page.getByRole('complementary', { name: 'История ИИ-помощника' });
  if (!(await history.isVisible())) await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  await history.getByRole('button', { name: 'Новый разговор', exact: true }).click();
  // setInputFiles can bypass the modal's inert background. Wait for the new
  // conversation to open: the previous one can also have exactly one message.
  if (page.viewportSize()!.width >= 1100) {
    await expect(history).toBeVisible();
    await expect(history.locator('li[aria-current=true]')).toContainText('Разговор без вопроса');
  } else await expect(history).toBeHidden();
  await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
}

test('Сбой проверки входа не превращает личный чат в гостевой', async ({ page }) => {
  await login(page, 'student');
  const me = process.env.E2E_API_URL + '/auth/me';
  let failures = 0;
  let guestMessages = 0;
  page.on('request', r => {
    if (r.method() === 'POST' && r.url().endsWith('/assistant/guest/messages')) guestMessages++;
  });
  const guest = page.getByRole('region', { name: 'Гостевой чат' });
  await page.route(me, async route => {
    if (route.request().method() === 'GET' && failures < 2) {
      failures++;
      await route.fulfill({ status: 500, json: { message: 'Не удалось выполнить запрос.', code: 'internal_error' } });
    } else await route.continue();
  });
  await page.goto('/assistant');
  const alert = page.getByRole('main').getByRole('alert');
  const retry = alert.getByRole('button', { name: 'Повторить', exact: true });
  await expect(retry).toBeVisible();
  await expect(guest).toHaveCount(0);
  await retry.click();
  await expect.poll(() => failures).toBe(2);
  await expect(retry).toBeVisible();
  await expect(guest).toHaveCount(0);
  await retry.click();
  await expandAssistantOverview(page);
  await expect(page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' })).toBeVisible();
  expect(guestMessages).toBe(0);
});

test('Фото в ИИ-помощнике: решение, нечитаемое фото и сбой', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/assistant');
  await expandAssistantOverview(page);
  await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();
  // Viewports share a seeded user on the PostgreSQL lane, not a conversation.
  await openFreshConversation(page);

  const send = async (png: string, expected: RegExp) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Прикрепить фото задания' }).click(),
    ]);
    await chooser.setFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    const [accepted] = await Promise.all([
      page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/photo')),
      page.getByRole('button', { name: 'Отправить фото', exact: true }).click(),
    ]);
    expect(accepted.status()).toBe(202);
    expect(await accepted.json()).toMatchObject({ id: expect.any(String) });
    // The first status request can arrive before the test reads the receipt.
    // Wait for the settled answer instead; this still exercises the worker and polling.
    await expect(page.locator('.as-thread .tg-text').last()).toHaveText(expected, { timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();
    await expectNoHorizontalScroll(page);
  };
  const answer = page.locator('.as-thread .as-item.in').last();
  const linkName = 'Найти преподавателя';
  await send(sample!, /Вычтем 2 из обеих частей/);
  const knownLink = page.locator('.as-thread').getByRole('link', { name: linkName });
  await expect(knownLink).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Не понял',exact:true})).toHaveCount(0);

  await send(await blank(page, '#fff'), /Переснимите/);
  await expect(answer.getByRole('link', { name: linkName })).toHaveCount(0);
  await send(await blank(page, 'blue'), /не получается разобрать фото/);
  await expect(answer.getByRole('link', { name: linkName })).toHaveCount(0);
  // Another completed explanation and an explicit request, not an unreadable photo, surface help.
  await send(sample!, /Вычтем 2 из обеих частей/);
  await page.getByRole('button',{name:'Не понял',exact:true}).click();
  await expect(knownLink).toBeVisible();
  // Keep the real pointer click; it must not pass through a dialog or overlay.
  await knownLink.evaluate((link) => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(page.locator('.trk-modal-root')).toHaveCount(0);
  await expect(knownLink.locator('xpath=ancestor::*[@inert]')).toHaveCount(0);
  await knownLink.click();
  await expect(page).toHaveURL(/\/teachers\/\?subject=/);
  expect([...new URL(page.url()).searchParams]).toEqual([['subject', 'Математика']]);
});

test('Предпросмотр фото, отмена, лимит подписи, обрезка и удаление истории', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 'student');
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = (...args) => {
      const body = args[1]?.body;
      const file = body instanceof FormData ? body.get('file') : null;
      if (body instanceof FormData && file instanceof File) {
        (window as Window & { photoReceipt?: Promise<unknown> }).photoReceipt = createImageBitmap(file).then((bitmap) => {
          const result = { caption: body.get('text'), type: file.type, size: [bitmap.width, bitmap.height] };
          bitmap.close();
          return result;
        });
      }
      return fetch(...args);
    };
  });
  await page.goto('/me/chats/assistant');
  await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();
  await openFreshConversation(page);
  let submissions = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/photo')) submissions++; });
  const pick = () => page.locator('.as-compose input[type=file]').setInputFiles({
    name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(sample!, 'base64'),
  });
  const text = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await text.fill('x'.repeat(501));
  await pick();
  await expect(page.getByRole('img', { name: 'Локальный предпросмотр фото задания' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Отправить фото', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  expect(submissions).toBe(0);
  await expect(text).toHaveValue('x'.repeat(501));

  await pick();
  await page.getByRole('textbox', { name: 'Подпись к фото' }).fill('x'.repeat(500));
  await page.getByText('Обрезать фото', { exact: true }).click();
  await page.getByRole('slider', { name: /слева/i }).fill('50');
  const response = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/photo'));
  await page.getByRole('button', { name: 'Отправить фото', exact: true }).click();
  expect((await response).status()).toBe(202);
  const receipt = await page.evaluate(() => (window as Window & { photoReceipt?: Promise<unknown> }).photoReceipt);
  expect(receipt).toEqual({ caption: 'x'.repeat(500), type: 'image/jpeg', size: [240, 160] });
  await expect(page.locator('.as-thread .tg-text').last()).toHaveText(/не получается разобрать фото/);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  await page.getByRole('button', { name: 'Удалить текущий разговор', exact: true }).click();
  await page.getByRole('button', { name: 'Удалить разговор', exact: true }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  await expect(page.locator('.as-thread')).not.toContainText('x'.repeat(500));
});

test('Сбой фото и отправки: история без снимка, после удаления повтор открывает чистый разговор', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const history = page.getByRole('button', { name: 'История разговоров с ИИ-помощником' });
  const messages = page.locator('.as-thread .tg-text');
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await history.click();
  await page.getByRole('button', { name: 'Новый разговор', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const caption = 'Посмотри на последнюю строку';
  const png = await blank(page, 'blue');
  await field.fill(caption);
  await page.locator('.as-compose input[type=file]').setInputFiles({
    name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await page.getByRole('button', { name: 'Отправить фото', exact: true }).click();
  await expect(messages.last()).toHaveText(/не получается разобрать фото/, { timeout: 10000 });
  await page.reload();
  await expect(messages.nth(1)).toHaveText('Фото задания');
  await expect(messages.last()).toHaveText(/не получается разобрать фото/);
  await expect(page.locator('.as-thread')).not.toContainText(caption);
  await expect(page.locator('.as-thread img, .as-thread a')).toHaveCount(0);

  const draft = 'Как найти корень?';
  await page.route('**/assistant/threads/*/messages', route => route.abort());
  await field.fill(draft);
  await field.press('Enter');
  await expect(page.locator('.as-compose')).toContainText('Проверьте соединение');
  await expect(field).toHaveValue(draft);
  await history.click();
  await page.getByRole('button', { name: 'Удалить текущий разговор' }).click();
  // DELETE succeeds, but creating its replacement fails. Retrying must not open another conversation.
  await page.route('**/assistant/threads', route => route.request().method() === 'POST' ? route.abort() : route.continue());
  let deletes = 0;
  let creates = 0;
  page.on('request', r => {
    const path = new URL(r.url()).pathname;
    if (r.method() === 'DELETE' && /^\/assistant\/threads\/[^/]+$/.test(path)) deletes++;
    if (r.method() === 'POST' && path === '/assistant/threads') creates++;
  });
  const deleted = page.waitForResponse(r => r.request().method() === 'DELETE' && r.url().includes('/assistant/threads/'));
  await page.getByRole('button', { name: 'Удалить разговор', exact: true }).click();
  expect((await deleted).status()).toBe(204);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Failure to open the replacement belongs to history, not to the completed deletion.
  const pane = page.getByRole('complementary', { name: 'История ИИ-помощника' });
  await expect(pane.getByRole('alert')).toContainText('Проверьте соединение');
  expect([deletes, creates]).toEqual([1, 1]);
  await page.unroute('**/assistant/threads');
  const fresh = page.waitForResponse(r => r.url().endsWith('/assistant/threads') && r.request().method() === 'POST');
  await pane.getByRole('button', { name: 'Повторить открытие разговора' }).click();
  expect((await fresh).status()).toBe(201);
  if (page.viewportSize()!.width >= 1100) await expect(pane).toBeVisible();
  else await expect(pane).toBeHidden();
  expect([deletes, creates]).toEqual([1, 2]);
  await expect(messages).toHaveCount(1);
  await expect(field).toHaveValue('');
  await expect(page.locator('.as-compose')).not.toContainText('Проверьте соединение');
  await expectNoHorizontalScroll(page);
});
