import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('анкета: при добавлении и удалении достижений фокус остаётся в списке', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=2');
  const add = page.getByRole('button', { name: 'Добавить достижение' });
  const remove = page.getByRole('button', { name: 'Удалить достижение' });
  const titles = page.getByLabel('Название', { exact: true });
  await expect(add).toBeVisible();
  for (let i = await titles.count(); i < 5; i++) {
    await add.press('Enter');
    await expect(titles.nth(i)).toBeFocused();
    await expect(titles.nth(i)).toBeInViewport();
    await titles.nth(i).fill('Курс №' + i);
  }
  await expect(add).toHaveCount(0);
  await remove.last().press('Enter');
  await expect(add).toBeFocused();
  await expect(add).toBeInViewport();
  const following = await titles.nth(2).inputValue();
  await remove.nth(1).press('Enter');
  await expect(titles).toHaveCount(3);
  await expect(titles.nth(1)).toBeFocused();
  await expect(titles.nth(1)).toHaveValue(following);
  await expectNoHorizontalScroll(page);
});
