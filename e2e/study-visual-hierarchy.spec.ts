import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Разборы: иллюстрации объясняют выбор, а заголовки не сливаются с содержимым', async ({ page }) => {
  await page.goto('/learn/');
  const main = page.getByRole('main');
  const h1 = main.getByRole('heading', { name: 'Разобраться с заданием', level: 1 });
  const ai = main.getByRole('region', { name: 'Есть своё задание?' });
  const topics = main.getByRole('region', { name: 'Разборы и тесты' });
  await expect(h1).toBeVisible();
  await expect(ai).toBeVisible();
  const radius = await ai.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  expect(radius).toBeGreaterThanOrEqual(24);
  for (const art of [ai.locator('img'), topics.locator('img')]) {
    await art.scrollIntoViewIfNeeded();
    await expect.poll(() => art.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
    await expect(art).toHaveAttribute('alt', '');
  }
  const button = ai.getByRole('link', { name: 'Спросить ИИ', exact: true });
  const aiTitle = await ai.getByRole('heading').boundingBox();
  const helper = await ai.getByText('Задайте вопрос текстом без входа. Для разбора по фото войдите.').boundingBox();
  expect(helper!.y - (aiTitle!.y + aiTitle!.height)).toBeGreaterThanOrEqual(10);
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const title = await topics.getByRole('heading', { name: 'Разборы и тесты', exact: true }).boundingBox();
  const filter = await topics.getByLabel('Предмет', { exact: true }).boundingBox();
  expect(filter!.y - (title!.y + title!.height)).toBeGreaterThanOrEqual(16);
  await expectNoHorizontalScroll(page);
  await button.press('Enter');
  await expect(page.getByRole('main').getByRole('link', { name: 'Войти для фото', exact: true })).toHaveAttribute('href', '/login?next=%2Fme%2Fchats%2Fassistant');
});
