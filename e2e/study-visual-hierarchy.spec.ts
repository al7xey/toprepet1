import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Разборы: без боковых иллюстраций, заголовки не сливаются с содержимым', async ({ page }) => {
  await page.goto('/learn/');
  const main = page.getByRole('main');
  const h1 = main.getByRole('heading', { name: 'Разборы и тесты', level: 1 });
  const topics = main.locator('.p-study-library');
  const button = main.getByRole('link', { name: 'Спросить ИИ', exact: true });
  await expect(h1).toBeVisible();
  await expect(topics.getByLabel('Поиск по темам')).toBeInViewport();
  await expect(main.getByRole('heading', { name: 'Есть своё задание?' })).toHaveCount(0);
  await expect(topics.locator('img')).toHaveCount(0);
  await expect(topics.getByRole('heading', { name: 'Математика', level: 2 })).toBeVisible();
  expect(await topics.evaluate(el => Boolean(el.compareDocumentPosition(el.parentElement!.querySelector('a[href="/assistant"]')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const title = await h1.boundingBox();
  const filter = await topics.getByLabel('Предмет', { exact: true }).boundingBox();
  expect(filter!.y - (title!.y + title!.height)).toBeGreaterThanOrEqual(16);
  await expectNoHorizontalScroll(page);
  await button.press('Enter');
  await expect(page).toHaveURL(/\/assistant\/?$/);
  await expect(page.getByRole('textbox').first()).toBeVisible();
});
