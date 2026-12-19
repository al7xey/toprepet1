import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(process.env.E2E_ASSISTANT_FIXTURE !== '1' || !loopback.test(api ?? '') ||
  !loopback.test(process.env.E2E_BASE_URL ?? ''), 'Только временный Django и локальный транспорт модели');
test.use({ launchOptions: { args: ['--disable-webgl', '--disable-gpu'] } });
test.beforeEach(async ({ context, baseURL }) => {
  const local = [baseURL, api];
  await context.route('**/*', route =>
    local.includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
});

async function capture(page: Page, state: string) {
  const dir = process.env.E2E_ASSISTANT_QA_SHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, state + '.png') });
}

async function enter(page: Page) {
  await page.goto('/');
  await page.locator('header').getByRole('link', { name: 'ИИ-помощник', exact: true }).filter({ visible: true }).first().click();
}

async function login(page: Page, email: string) {
  await page.goto('/login?next=/me/chats/assistant');
  const card = page.locator('.trk-auth-card');
  await card.getByLabel('Почта', { exact: true }).fill(email);
  await card.getByLabel('Пароль', { exact: true }).fill('only-for-isolated-browser-test');
  await card.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/assistant/');
  await expect(page).toHaveURL(/\/me\/chats\/assistant\/?$/);
}

test('Гость: ошибка настоящего Django → повтор → локальная история без повторной отправки', async ({ page }) => {
  await enter(page);
  const question = 'Повтор: сколько будет семь плюс два?';
  const ask = page.getByRole('textbox', { name: 'Сообщение помощнику' });
  await ask.fill(question);
  const response = () => page.waitForResponse(r => r.url() === api + '/assistant/guest/messages' && r.request().method() === 'POST');
  const [unavailable] = await Promise.all([response(), page.getByRole('button', { name: 'Отправить сообщение' }).click()]);
  expect(unavailable.status()).toBe(503);
  await expect(page.getByRole('alert')).toContainText('Не удалось получить ответ');
  await expect(page.locator('.guest-message.assistant')).toHaveCount(0);
  await capture(page, 'guest-after-outage');
  const [recovered] = await Promise.all([response(), page.getByRole('button', { name: 'Повторить', exact: true }).click()]);
  expect(recovered.status()).toBe(200);
  expect(await recovered.json()).toMatchObject({ text: 'Ответ стенда: ' + question, source: 'gigachat' });
  await expect(page.getByRole('log')).toContainText('Ответ стенда: ' + question);
  await expect(page.getByRole('link', { name: 'Найти репетитора по предмету' })).toBeVisible();
  expect(recovered.request().postDataJSON().history).toEqual([]);
  let writes = 0;
  page.on('request', r => { if (r.url() === api + '/assistant/guest/messages' && r.method() === 'POST') writes++; });
  await page.reload();
  await expect(page.locator('.guest-message.assistant')).toHaveCount(1);
  await expect(page.getByRole('log')).toContainText('Ответ стенда: ' + question);
  expect(writes).toBe(0);
  await capture(page, 'guest-after-retry');
  expect((await page.request.get(api + '/assistant/threads')).status()).toBe(401);
});

test('Ученик: восстановление после сбоя, серверная история и разделение трёх сеансов', async ({ page, context }) => {
  // Start with a completed guest turn: entering a student account must not import it.
  await enter(page);
  const guest = 'Вопрос только гостя о дробях';
  await page.getByRole('textbox', { name: 'Сообщение помощнику' }).fill(guest);
  await page.getByRole('button', { name: 'Отправить сообщение' }).click();
  await expect(page.getByRole('log')).toContainText('Ответ стенда: ' + guest);

  // Isolated fixture users: no external account, inbox or provider.
  await login(page, 'reader-a@example.invalid');
  const box = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  const button = page.getByRole('button', { name: 'Отправить', exact: true });
  const question = 'Повтор: объясни сложение дробей.';
  const send = async () => {
    await box.fill(question);
    const [r] = await Promise.all([page.waitForResponse(r => r.url().startsWith(api + '/assistant/threads/') &&
      r.url().endsWith('/messages') && r.request().method() === 'POST'), button.click()]);
    expect(r.status()).toBe(200);
    return { data: await r.json(), url: r.url().slice(0, -'/messages'.length) };
  };
  await expect(page.locator('.as-thread')).not.toContainText(guest);
  const first = await send();
  expect(first.data.messages[1].source).toBe('rules');
  await expect(page.locator('.as-thread')).toContainText('не получается связаться с нейросетью');
  await capture(page, 'student-after-outage');
  const second = await send();
  expect(second.data.messages[1].source).toBe('gigachat');
  const answer = 'Ответ стенда: ' + question;
  await expect(page.locator('.as-thread')).toContainText(answer);
  await page.reload();
  await expect(page.locator('.as-thread')).toContainText(answer);
  await capture(page, 'student-after-retry');
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  await expect(page.getByRole('heading', { name: 'История ИИ-помощника' })).toBeVisible();
  const saved = await (await page.request.get(second.url)).json();
  expect(saved.messages.filter((m: { text: string }) => m.text === answer)).toHaveLength(1);
  expect(saved.messages.map((m: { text: string }) => m.text)).not.toContain(guest);
  await context.clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await login(page, 'reader-a@example.invalid');
  await expect(page.locator('.as-thread')).toContainText(answer);
  await context.clearCookies();
  await login(page, 'reader-b@example.invalid');
  await expect(page.locator('.as-thread')).toContainText('Привет!');
  await expect(page.locator('.as-thread')).not.toContainText(question);
  expect((await page.request.get(second.url)).status()).toBe(404);
});
