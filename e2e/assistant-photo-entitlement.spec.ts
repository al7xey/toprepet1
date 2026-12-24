import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Фото задания: Free не может отправить снимок; явный пробный Plus открывает разбор без покупки', async ({
  page, baseURL,
}) => {
  const api = process.env.E2E_API_URL;
  const sample = process.env.E2E_ASSISTANT_IMAGE;
  const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(process.env.E2E_JOURNEY_MODE !== 'photo-entitlement' ||
    !process.env.E2E_JOURNEY_TEST_DIR || !sample ||
    !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''), 'Только отдельная SQLite preview с локальным обработчиком');

  await page.context().route('**/*', route =>
    [api, baseURL].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const headers = { Origin: baseURL! };
  const signup = await page.request.post(api + '/auth/signup', {
    headers,
    data: {
      email: randomUUID() + '@example.invalid', password: randomBytes(32).toString('base64url'),
      role: 'student', name: 'Ученик стенда', termsVersion: SIGNUP_TERMS_VERSION,
    },
  });
  expect(signup.status()).toBe(201);
  const image = { name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(sample!, 'base64') };
  const attach = page.getByRole('button', { name: 'Прикрепить фото задания' });
  const messages = page.locator('.as-thread .tg-text');

  const openAssistant = async (available: boolean) => {
    const status = page.waitForResponse(r => r.url() === api + '/assistant/status' && r.request().method() === 'GET');
    await page.goto('/me/chats/assistant');
    const response = await status;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ photo: available, photoProvider: available ? 'stub' : null, ai: false });
    await expect(page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' })).toBeVisible();
  };

  await openAssistant(false);
  await expect(messages).toHaveCount(1);
  await expect(attach).toHaveCount(0);
  const threads = await page.request.get(api + '/assistant/threads');
  expect(threads.status()).toBe(200);
  const items = await threads.json();
  expect(items).toHaveLength(1);
  const thread = api + '/assistant/threads/' + items[0].id;

  // Hiding the attachment button is not the security boundary.
  const rejected = await page.request.post(thread + '/photo', { headers, multipart: { file: image } });
  expect(rejected.status()).toBe(403);
  expect(await rejected.json()).toMatchObject({ code: 'plus_required' });
  expect((await (await page.request.get(thread)).json()).messages).toHaveLength(1);

  await page.goto('/account/subscription?product=plus');
  await expect(page.getByText('Сейчас действует бесплатный уровень.')).toBeVisible();
  const trial = page.waitForResponse(r => r.url() === api + '/me/practice' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Включить пробные 30 дней', exact: true }).click();
  const activated = await trial;
  expect(activated.status()).toBe(200);
  expect(await activated.json()).toMatchObject({ active: true, trialEnd: expect.any(String), paidEnd: null });
  await expect(page.getByText(/Пробный доступ до/)).toBeVisible();

  await openAssistant(true);
  await expect(attach).toBeEnabled();
  const chooser = page.waitForEvent('filechooser');
  await attach.click();
  await (await chooser).setFiles(image);
  await expect(page.getByRole('img', { name: 'Локальный предпросмотр фото задания' })).toBeVisible();
  const accepted = page.waitForResponse(r => r.url() === thread + '/photo' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Отправить фото', exact: true }).click();
  expect((await accepted).status()).toBe(202);
  await expect(messages.last()).toContainText('Вычтем 2 из обеих частей', { timeout: 15_000 });
  await expect(messages).toHaveCount(3);
  await expectNoHorizontalScroll(page);

  await page.reload();
  await expect(messages).toHaveCount(3);
  await expect(messages.nth(1)).toHaveText('Фото задания');
  await expect(messages.last()).toContainText('Вычтем 2 из обеих частей');
  await expect(page.locator('.as-thread img')).toHaveCount(0);
  const history = await page.request.get(api + '/me/preview-orders/plus/history?page=1');
  expect(history.status()).toBe(200);
  expect(await history.json()).toMatchObject({ items: [] });
});
