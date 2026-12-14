import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('Из жалоб после поиска и перезагрузки возвращаемся к решённым спорам', async ({ page, baseURL }) => {
  test.skip(!!process.env.E2E_API_URL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  await login(page, 'admin');
  await page.goto('/admin/disputes');
  const resolved = page.getByRole('tab', { name: 'Решённые' });
  await resolved.press('Enter');
  await expect(resolved).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('link', { name: 'Жалобы на чаты' }).press('Enter');
  const back = page.locator('main a.trk-back');
  await expect(back).toHaveAttribute('href', '/admin/disputes?status=resolved');
  await page.getByRole('tab', { name: 'Рассмотренные' }).press('Enter');
  const query = page.getByLabel('Номер обращения');
  await query.fill('unknown');
  await query.press('Enter');
  await expect(page.getByText('Жалоба с таким номером не найдена')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить поиск' }).press('Enter');
  await expect(page.getByRole('tab', { name: 'Рассмотренные' })).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await back.focus();
  await expect(back).toBeInViewport();
  await back.press('Enter');
  await expect(page.getByRole('heading', { name: 'Споры', exact: true })).toBeVisible();
  await expect(resolved).toHaveAttribute('aria-selected', 'true');
  await expectNoHorizontalScroll(page);
});

test('Быстрый поиск учитывает только что выбранную вкладку жалоб', async ({ page, baseURL }) => {
  test.skip(!!process.env.E2E_API_URL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  await login(page, 'admin');
  await page.goto('/admin/chat-reports');
  const query = page.getByLabel('Номер обращения');
  await query.fill('unknown');
  const reviewed = page.getByRole('tab', { name: 'Рассмотренные' });
  // Обе команды до следующей отрисовки: быстрый Enter не должен восстанавливать старую вкладку.
  await reviewed.evaluate((button: HTMLButtonElement) => {
    button.click();
    document.querySelector<HTMLFormElement>('main form')!.requestSubmit();
  });
  await expect(page.getByText('Жалоба с таким номером не найдена')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить поиск' }).press('Enter');
  await expect(reviewed).toHaveAttribute('aria-selected', 'true');
  await expectNoHorizontalScroll(page);
});
