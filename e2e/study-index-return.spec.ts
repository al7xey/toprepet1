import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Назад из разбора возвращает к прочитанной теме, Tab ведёт к следующей', async ({ page }) => {
  await page.goto('/learn/');
  const links = page.locator('.p-study-index a');
  await links.last().waitFor();
  const index = (await links.count()) - 2;
  const topic = links.nth(index);
  const title = await topic.innerText();
  await topic.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveText('Все предметы');
  await expect(topic).toHaveText(title);
  await expect(topic).toBeFocused();
  await expect(topic).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press('Tab');
  await expect(links.nth(index + 1)).toBeFocused();
  await expectNoHorizontalScroll(page);

  const fresh = await page.context().newPage();
  await fresh.goto('/learn/');
  await expect(fresh.locator('.p-study-index a').last()).toBeVisible();
  await expect(fresh.locator('.p-study-index a:focus')).toHaveCount(0);
  await expect(fresh.getByRole('heading', { name: 'Тестирование', exact: true })).toBeInViewport();
  await fresh.close();
});

test('«Все темы» из прямой ссылки ведёт к предмету, без старого фокуса', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveText('Математика');
  await expect(page.getByRole('link', { name: 'Линейные уравнения' })).toBeVisible();
  await expect(page.locator('.p-study-index a:focus')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('Экранная стрелка возвращает в общий список и на ту же тему', async ({ page }) => {
  await page.goto('/learn/');
  const links = page.locator('.p-study-index a');
  const topic = links.nth(1);
  const title = await topic.innerText();
  await topic.press('Enter');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Все темы', exact: true }).press('Enter');
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveText('Все предметы');
  await expect(topic).toHaveText(title);
  await expect(topic).toBeFocused();
  await expect(topic).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press('Tab');
  await expect(links.nth(2)).toBeFocused();
  await expectNoHorizontalScroll(page);
});
