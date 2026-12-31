import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Uses isolated demo applications');
const capture = process.env.TOPREPET_REQUEST_LINK_CAPTURE;

test('выбранная заявка из ленты открывает правильный отклик', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/requests');
  const phrase = 'Помогите сыну с домашними заданиями по английскому.';
  const card = page.getByRole('article').filter({ hasText: phrase });
  const button = card.getByRole('link', { name: 'Откликнуться', exact: true });
  await expect(button).toBeVisible();
  await button.press('Enter');
  const response = page.getByRole('dialog', { name: 'Отклик на заявку' });
  await expect(response).toBeVisible();
  const details = response.getByRole('group', { name: 'Данные отклика' });
  await expect(details.getByText(phrase, { exact: true })).toBeVisible();
  await expect(details).toContainText('6 класс');
  await expect(details).not.toContainText('Взрослый, A2');
  if (capture) await page.screenshot({ path: capture + '-target.png' });
  await response.getByRole('button', { name: 'Закрыть', exact: true }).press('Enter');
  await expect(response).toHaveCount(0);
  await expect(page).toHaveURL(/\/tutor\/requests\/?$/);
  await expect(page.getByRole('article').filter({ hasText: phrase }).getByRole('button', { name: 'Откликнуться' })).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('устаревшая ссылка не маскируется списком новых заявок', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/requests/demo-closed-missing');
  const warning = page.getByText('Эта заявка больше не доступна для отклика.', { exact: true });
  await expect(page.getByRole('heading', { name: 'Заявки', exact: true })).toBeVisible();
  await expect(warning).toBeVisible();
  if (capture) await page.screenshot({ path: capture + '-unavailable.png' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'К новым заявкам' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Заявки', exact: true })).toBeFocused();
  await expect(warning).toHaveCount(0);
});
