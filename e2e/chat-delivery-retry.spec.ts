import { expect, test } from '@playwright/test';
import { login } from './helpers';

// Independent of the desktop-only, serial release journey. Both roles also run on touch viewports.
for (const role of ['student', 'tutor'] as const) {
  test(`Django: ${role}, потерянный ответ не дублирует текст, а отказ фото объясняет повтор`, async ({ page }) => {
    const api = process.env.E2E_API_URL;
    test.skip(!api || !['localhost', '127.0.0.1'].includes(new URL(api).hostname), 'Только изолированный Django на этом компьютере.');
    await login(page, role);
    await page.goto(role === 'student' ? '/me/chats/c-1' : '/tutor/chats/c-1');
    const box = page.getByLabel('Сообщение', { exact: true });
    const text = `Проверка доставки ${role} ${Date.now().toString(36)}`;
    const endpoint = (url: URL) => url.pathname === '/conversations/c-1/messages';
    const attempts: string[] = [];
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      attempts.push(route.request().postDataJSON().clientRequestId);
      if (attempts.length === 1) {
        const saved = await route.fetch();
        expect(saved.status()).toBe(201);
        return route.abort('failed'); // Django committed, browser never received a receipt.
      }
      return route.continue();
    });
    await box.fill(text);
    await box.press('Enter');
    await expect(page.locator('.tg-compose [role=alert]')).toBeVisible();
    await expect(box).toHaveValue(text);
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(box).toHaveValue('');
    const messages = page.getByRole('log').getByText(text, { exact: true });
    await expect(messages).toHaveCount(1);
    await box.fill(text);
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(messages).toHaveCount(2);
    expect(attempts).toHaveLength(3);
    expect(attempts[1]).toBe(attempts[0]);
    expect(attempts[2]).not.toBe(attempts[0]);
    await page.reload();
    await expect(messages).toHaveCount(2);
    await page.unroute(endpoint);

    // An ordinary upload failure, before reaching Django. No automatic re-upload.
    await page.route(endpoint, (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 503, json: { message: 'Сервис временно недоступен.' } })
      : route.continue());
    const photo = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await page.locator('input[type=file]').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
    await expect(page.getByRole('img',{name:'Фото перед отправкой'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Отправить',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Отправить фото',exact:true}).click();
    await expect(page.locator('.tg-compose [role=alert]')).toContainText('Если фото нет, выберите его заново.');
    await expect(page.locator('input[type=file]')).toHaveValue('');
  });
}
