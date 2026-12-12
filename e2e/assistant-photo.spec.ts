import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const sample = process.env.E2E_ASSISTANT_IMAGE;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(!sample || !local.test(process.env.E2E_API_URL ?? ''), 'Нужны локальный Django, фоновый процесс и синтетическая задача.');
test.beforeEach(async ({ baseURL }) => {
  test.skip(!local.test(baseURL ?? ''), 'Фото-тест разрешён только на локальном стенде');
});
test('Фото в Ai-репете: решение, нечитаемое фото и сбой', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/assistant');
  await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();
  // Viewports share a seeded user on the PostgreSQL lane, not a conversation.
  await page.getByRole('button', { name: 'История разговоров с Ai-репетом' }).click();
  await page.getByRole('button', { name: 'Новый разговор', exact: true }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);

  const send = async (png: string, expected: RegExp) => {
    const next = page.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().endsWith('/photo'));
    await page.locator('.as-compose input[type=file]').setInputFiles({
      name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    });
    await page.getByRole('button', { name: 'Отправить фото', exact: true }).click();
    const accepted = await next;
    expect(accepted.status()).toBe(202);
    const { id } = await accepted.json();
    await page.waitForResponse((response) => response.url().endsWith('/photo/' + id));
    await expect(page.locator('.as-thread .tg-text').last()).toHaveText(expected, { timeout: 10000 });
    await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();
    await expectNoHorizontalScroll(page);
  };
  const blank = (color: string) => page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(',')[1];
  }, color);
  const answer = page.locator('.as-thread .as-item.in').last();
  const linkName = 'Репетиторы по этому предмету';
  await send(sample!, /Вычтем 2 из обеих частей/);
  const knownLink = page.locator('.as-thread').getByRole('link', { name: linkName });
  await expect(knownLink).toHaveCount(1);
  await expect(answer.getByRole('link', { name: linkName })).toBeVisible();

  await send(await blank('#fff'), /Переснимите/);
  await expect(answer.getByRole('link', { name: linkName })).toHaveCount(0);
  await send(await blank('orange'), /не получается разобрать фото/);
  await expect(answer.getByRole('link', { name: linkName })).toHaveCount(0);
  // Return to the earlier answer as a reader would, not under floating chat controls.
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
  await page.getByRole('button', { name: 'История разговоров с Ai-репетом' }).click();
  await page.getByRole('button', { name: 'Новый разговор', exact: true }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  let submissions = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/photo')) submissions++; });
  const pick = () => page.locator('.as-compose input[type=file]').setInputFiles({
    name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(sample!, 'base64'),
  });
  const text = page.getByRole('textbox', { name: 'Сообщение Ai-репету' });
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
  await page.getByRole('button', { name: 'История разговоров с Ai-репетом' }).click();
  await page.getByRole('button', { name: 'Удалить текущий разговор', exact: true }).click();
  await page.getByRole('button', { name: 'Удалить разговор', exact: true }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  await expect(page.locator('.as-thread')).not.toContainText('x'.repeat(500));
});
