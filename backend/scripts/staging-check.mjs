// Run twice with a complete restart in between. No storage state crosses the restart.
import { chromium, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const role = process.argv[2];
const student = role === 'student';
const web = 'http://127.0.0.1:4417';
const api = 'http://127.0.0.1:8417';
const receipt = process.argv[3];
const email = student ? 'olga@mail.ru' : 'ekaterina@toprepet.ru';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL: web,
    viewport: { width: student ? 390 : 1440, height: 900 },
  });
  await page.route('**/*', (route) =>
    [web, api].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  const catalog = page.waitForResponse(
    (r) => r.url().split('?')[0] === api + '/tutors' && r.ok(),
  );
  await page.goto('/teachers');
  expect((await (await catalog).json()).items.length).toBeGreaterThan(0);
  await expect(page.locator('a.tc').first()).toBeVisible();

  await page.goto('/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill('demo');
  const login = page.waitForResponse(api + '/auth/login');
  await page.locator('main button[type=submit]').click();
  expect((await login).ok()).toBe(true);
  await expect(page).not.toHaveURL(/\/login/);
  const me = await page.request.get(api + '/auth/me');
  expect((await me.json()).role).toBe(role);
  await page.goto(student ? '/me/chats/c-1' : '/tutor/chats/c-1');
  const thread = page.locator('.tg-thread');
  const photo = thread.locator('.tg-photo').last();
  if (student) {
    const text =
      'Проверка стенда ' +
      randomBytes(10).toString('hex').replace(/[0-9]/g, 'x');
    await page.getByLabel('Сообщение', { exact: true }).fill(text);
    const sent = page.waitForResponse(
      (r) =>
        r.url() === api + '/conversations/c-1/messages' &&
        r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    expect((await sent).ok()).toBe(true);
    await expect(thread.getByText(text, { exact: true })).toBeVisible();
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      canvas.getContext('2d').fillRect(0, 0, 16, 16);
      return canvas.toDataURL().split(',')[1];
    });
    const uploaded = page.waitForResponse(
      (r) =>
        r.url() === api + '/conversations/c-1/messages' &&
        r.request().method() === 'POST',
    );
    await page
      .locator('input[type=file]')
      .setInputFiles({
        name: 'test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
      });
    const response = await uploaded;
    expect(response.status()).toBe(201);
    const id = (await response.json()).id;
    const url = api + '/conversations/c-1/messages/' + id + '/image';
    await expect(photo).toHaveAttribute('src', url);
    writeFileSync(receipt, JSON.stringify({ text, url }));
  } else {
    const { text, url } = JSON.parse(readFileSync(receipt, 'utf8'));
    await expect(thread.getByText(text, { exact: true })).toBeVisible();
    await expect(photo).toHaveAttribute('src', url);
    const guest = await browser.newContext();
    expect((await guest.request.get(url)).status()).toBe(401);
  }
  await expect
    .poll(() => photo.evaluate((img) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  console.log(
    student
      ? 'Student: catalog, login, message and image OK'
      : 'Tutor: catalog, login, message and private image survived restart; guest denied',
  );
} finally {
  await browser.close();
}
