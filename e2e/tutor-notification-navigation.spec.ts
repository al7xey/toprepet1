import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.skip(!!process.env.E2E_API_URL, 'Демо-уведомление');
test('Репетитор: из урока после перезагрузки можно вернуться к уведомлениям с клавиатуры', async ({
  page,
}) => {
  await login(page, 'tutor');
  await page.goto('/tutor/notifications');
  const row = page.locator('a.trk-note-row[href="/tutor/lessons/l-2"]');
  await row.press('Enter');
  await expect(page).toHaveURL(/\/tutor\/lessons\/l-2$/);
  await page.reload();
  const back = page.locator('main a.trk-back');
  await expect(back).toHaveAttribute('href', '/tutor/notifications');
  await expect(back).toHaveAccessibleName('К уведомлениям');
  await back.focus();
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport();
  await back.press('Enter');
  await expect(page).toHaveURL(/\/tutor\/notifications$/);
  await expect(row).toBeVisible();
  await expectNoHorizontalScroll(page);
  const direct = await page.context().newPage();
  await direct.goto('/tutor/lessons/l-2');
  const directBack = direct.locator('main a.trk-back');
  await expect(directBack).toHaveAttribute('href', '/tutor/lessons');
  await expect(directBack).toHaveAccessibleName('Уроки');
});

test('Пустой список репетитора после перезагрузки не предлагает прочитать все', async ({
  page,
}) => {
  await login(page, 'tutor');
  await page.goto('/tutor/notifications');
  await expect(page.locator('a.trk-note-row').first()).toBeVisible();
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key) ?? '{}');
    state.notifications = [];
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await expect(page.getByText('Пока тихо', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Прочитать все' })).toHaveCount(
    0,
  );
  await expect(page.locator('.trk-note-row')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});
