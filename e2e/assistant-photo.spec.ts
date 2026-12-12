import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const sample = process.env.E2E_ASSISTANT_IMAGE;
test.skip(!sample || !process.env.E2E_API_URL, 'Нужны локальный Django, фоновый процесс и синтетическая задача.');
test('Фото в Ai-репете: решение, нечитаемое фото и сбой', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/assistant');
  await expect(page.getByRole('button', { name: 'Прикрепить фото задания' })).toBeEnabled();

  const send = async (png: string, expected: RegExp) => {
    const next = page.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().endsWith('/photo'));
    await page.locator('.as-compose input[type=file]').setInputFiles({
      name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    });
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
  await send(sample!, /Вычтем 2 из обеих частей/);
  await send(await blank('#fff'), /Переснимите/);
  await send(await blank('orange'), /не получается разобрать фото/);
});
