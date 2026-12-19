import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

const api = process.env.E2E_API_URL;
const local = /^http:\/\/127\.0\.0\.1:\d+$/;
test.use({ serviceWorkers: 'block', ...(process.env.E2E_NEW_BROWSER === 'webkit' ? { browserName: 'webkit' } : {}) });

test.beforeEach(async ({ baseURL, context, page }) => {
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только изолированный Django с демо-анкетой');
  await context.route((url) => ![baseURL, api].includes(url.origin), (route) => route.abort());
  await login(page, 'tutor');
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('название темы и подпись предмета целиком вписываются в карточку анкеты', async ({ page, viewport }) => {
  await page.goto('/tutor/profile/edit?step=2');
  const math = button(page, 'Математика');
  await expect(math).toBeVisible();
  if ((await math.getAttribute('aria-pressed')) !== 'true') await math.click();
  const topics = page.getByRole('group', { name: 'Темы, с которыми вы помогаете' });
  const chip = topics.getByRole('button', { name: /Вопросы в Past Simple.*Английский язык/ });
  await expect(chip).toBeVisible();
  expect(await chip.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const card = el.closest('.trk-card')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const textFits = Array.from(range.getClientRects()).every((part) => part.left >= r.left - 1 && part.right <= r.right + 1);
    return r.left >= card.left && r.right <= card.right && r.height >= 44 && textFits;
  })).toBe(true);
  if (viewport && viewport.width <= 480) {
    expect(await chip.locator('small').evaluate((hint) => {
      const range = document.createRange();
      range.selectNodeContents(hint);
      return range.getClientRects().length;
    })).toBe(1);
  }
  await chip.press('Enter');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
});

test('ошибка сохранения цены видна, не переезжает на другой шаг и цену можно сохранить повторно', async ({ page }) => {
  await page.goto('/tutor/profile/edit?step=3');
  const price = page.getByLabel('Цена за урок, ₽', { exact: true });
  await price.fill('1775');
  const endpoint = api + '/tutor/profile';
  await page.route(endpoint, (route) => route.request().method() === 'PATCH' ? route.abort('failed') : route.continue());
  const next = button(page, 'Дальше');
  await next.press('Enter');
  const alert = page.getByRole('alert').filter({ hasText: 'Не удалось сохранить шаг анкеты' });
  await expect(alert.locator('..')).toBeFocused();
  await expect.poll(() => alert.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
  await expect(price).toHaveValue('1775');
  await button(page, 'Назад').press('Enter');
  await expect(page.getByRole('heading', { name: 'Что и как вы преподаёте' })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await page.goBack();
  await expect(price).toHaveValue('1775');
  await page.unroute(endpoint);
  const retry = page.waitForResponse((response) => response.url() === endpoint && response.request().method() === 'PATCH');
  await next.press('Enter');
  const saved = await retry;
  expect(saved.ok()).toBe(true);
  expect(await saved.json()).toMatchObject({ price: 1775 });
  await expect(page.getByRole('heading', { name: 'Когда вы свободны' })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('сбой загрузки документов отличается от пустого списка и повтор работает с клавиатуры', async ({ page }) => {
  const endpoint = api + '/tutor/documents';
  await page.route(endpoint, (route) => route.abort('failed'));
  await page.goto('/tutor/profile/edit?step=5');
  const docs = page.getByRole('region', { name: 'Документы', exact: true });
  const retry = docs.getByRole('button', { name: 'Повторить', exact: true });
  const alert = docs.getByRole('alert');
  await expect(alert).toContainText('Не удалось загрузить список документов.');
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  await expect(retry).toBeFocused();
  await page.unroute(endpoint);
  const load = page.waitForResponse((response) => response.url() === endpoint && response.request().method() === 'GET');
  await retry.press('Enter');
  const response = await load;
  expect(response.ok()).toBe(true);
  expect(Array.isArray(await response.json())).toBe(true);
  await expect(alert).toHaveCount(0);
  await expect(docs).toBeFocused();
  await expect(button(page, 'Опубликовать анкету')).toBeEnabled();
});
