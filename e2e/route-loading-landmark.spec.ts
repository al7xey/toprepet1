import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

async function expectMainAndSkip(page: Page) {
  // Deliberately include hidden DOM. A Suspense boundary must not leave the
  // previous main landmark and a second loading landmark in the document.
  const main = page.locator('main');
  await expect(main).toHaveCount(1);
  await expect(main).toBeVisible();
  await expect(page.locator('#main')).toHaveCount(1);
  await expect(main).toHaveAttribute('id', 'main');
  const skip = page.getByRole('link', { name: 'К содержимому' });
  await expect(skip).toHaveCount(1);
  await skip.focus();
  await skip.press('Enter');
  await expect(main).toBeFocused();
}

test('Холодный вход администратора: проверка сессии и ожидание модуля имеют один main', async ({ page, browserName }) => {
  await login(page, 'admin');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  // Fresh document and deliberately slow lazy chunk. This is the interval
  // where the completed role check used to leave a hidden main in Suspense.
  await page.route(/\/assets\/chat-reports-[^/?]+\.js(?:\?|$)/, async route => { await gate; await route.continue(); });
  await page.goto('/admin/chat-reports?status=resolved', { waitUntil: 'domcontentloaded' });
  try {
    await expect(page.getByRole('status', { name: 'Загрузка страницы' })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Загрузка страницы' })).toHaveCount(1);
    await expectMainAndSkip(page);
    if (process.env.ROUTE_LANDMARK_CAPTURE) await page.screenshot({path: process.env.ROUTE_LANDMARK_CAPTURE + '/admin-loading-' + browserName + '-' + test.info().project.name + '.png'});
  } finally { release(); }
  await expect(page.getByRole('heading', { name: 'Жалобы на чаты' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Рассмотренные' })).toHaveAttribute('aria-selected', 'true');
  await expectMainAndSkip(page);
  await page.reload();
  await expect(page.locator('main')).toContainText('Жалобы на чаты');
  await expect(page.getByRole('tab', { name: 'Рассмотренные' })).toHaveAttribute('aria-selected', 'true');
  await expectMainAndSkip(page);
  if (process.env.ROUTE_LANDMARK_CAPTURE) await page.screenshot({path: process.env.ROUTE_LANDMARK_CAPTURE + '/admin-reloaded-' + browserName + '-' + test.info().project.name + '.png'});
});

test('Гостевая заявка: проверка сессии и медленный модуль не дублируют main', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/assets\/new-[^/?]+\.js(?:\?|$)/, async route => { await gate; await route.continue(); });
  await page.goto('/me/requests/new', { waitUntil: 'domcontentloaded' });
  try {
    await expect(page.getByRole('status', { name: 'Загрузка страницы' })).toBeVisible();
    await expectMainAndSkip(page);
  } finally { release(); }
  await expect(page.getByRole('heading', { name: 'Создать заявку' })).toBeVisible();
  await expectMainAndSkip(page);
});
