import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('Репетитор возвращается из просмотра к своей анкете', async ({ page }) => {
  await login(page, 'tutor');
  await page.getByRole('link', { name: 'Профиль', exact: true }).first().click();
  await page.getByRole('link', { name: /^(Моя анкета|Анкета)$/ }).first().click();
  const title = page.getByRole('heading', { name: 'Моя анкета' });
  await expect(title).toBeVisible();
  const name = await page.locator('.trk-preview-head h2').innerText();
  await expectNoHorizontalScroll(page);
  await page.getByRole('link', { name: 'Открыть как ученик' }).press('Enter');
  await expect(page).toHaveURL(/\/teachers\/.+/);
  const heading = page.getByRole('heading', { name });
  await expect(heading).toBeVisible();
  await page.reload();
  await expect(heading).toBeVisible();
  await expectNoHorizontalScroll(page);
  const back = page.getByRole('link', { name: 'К моей анкете' })
    .or(page.getByRole('button', { name: 'Назад', exact: true }));
  await expect(back).toBeVisible();
  await back.press('Enter');
  await expect(page).toHaveURL(/\/tutor\/profile$/);
  await expect(title).toBeVisible();
  await page.getByRole('link', { name: 'Редактировать анкету' }).press('Enter');
  await expect(page).toHaveURL(/\/tutor\/profile\/edit/);
  await expectNoHorizontalScroll(page);
});
