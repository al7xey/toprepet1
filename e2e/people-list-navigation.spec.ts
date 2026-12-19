import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Использует локальный демо-кабинет');

test('Исчезнувшая анкета возвращает к карточке в «Моих репетиторах»', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/tutors');
  const card = page.locator('.trk-card').filter({ hasText: 'Екатерина Морозова' });
  const open = card.getByRole('link', { name: 'Открыть анкету' });
  await open.press('Enter');
  await expect(page.getByRole('heading', { name: 'Екатерина Морозова' })).toBeVisible();
  await page.evaluate(() => {
    const storageKey = 'toprepet-mock-v5';
    const store = JSON.parse(localStorage.getItem(storageKey)!);
    const tutor = store.tutors.find(({ id }: { id: string }) => id === 'ekaterina-morozova');
    tutor.status = 'draft';
    localStorage.setItem(storageKey, JSON.stringify(store));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Анкета не найдена' })).toBeVisible();
  await page.getByRole('button', { name: 'К моим репетиторам' }).press('Enter', { timeout: 5000 });
  await expect(page).toHaveURL(/\/me\/tutors\/?$/);
  await expect(card.getByText('Анкета сейчас недоступна')).toBeVisible();
  await expect(card.getByRole('link', { name: 'Открыть переписку' })).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('Возврат из истории и материалов сохраняет исходную кнопку и историю браузера', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/account');
  await page.getByRole('link', { name: 'Ученики', exact: true }).press('Enter');
  const tools = page.getByRole('navigation', { name: 'Работа с учениками' });
  const history = tools.getByRole('link', { name: 'Истории учеников' });
  const materials = tools.getByRole('link', { name: 'Материалы' });
  await history.press('Enter');
  await expect(page.getByRole('heading', { name: 'Истории учеников' })).toBeVisible();
  await page.reload();
  await page.getByRole('main').getByLabel('Ученики', { exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/tutor\/students\/?$/);
  await expect(history).toBeFocused({ timeout: 5000 });
  await page.keyboard.press('Tab');
  await expect(materials).toBeFocused();
  await materials.press('Enter');
  await expect(page.getByRole('heading', { name: 'Бесплатные материалы' })).toBeVisible();
  await page.goBack();
  await expect(materials).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/tutor\/account\/?$/);
});

test('прямой вход в историю сохраняет ссылку к списку учеников', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/history');
  await page.getByRole('main').getByRole('link', { name: 'Ученики', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/tutor\/students\/?$/);
});
