import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('TRD-200/212: скрытая анкета не ведёт в тупик, прежняя переписка доступна', async ({ page, browser, baseURL }) => {
  const localApi = process.env.E2E_API_URL;
  test.skip(!!localApi && process.env.E2E_NEW_PHASE !== 'my-tutors', 'Для API нужна отдельная локальная база и один worker');
  test.skip(!!localApi && (!/^http:\/\/127\.0\.0\.1:\d+$/.test(localApi) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '')), 'Изменяем только локальные демо-данные');
  const owner = localApi ? await browser.newPage({ baseURL, viewport: page.viewportSize() }) : page;
  await login(owner, 'tutor');
  await owner.goto('/tutor/profile');
  await owner.getByRole('button', { name: 'Скрыть анкету', exact: true }).click();
  await owner.getByRole('dialog').getByRole('button', { name: 'Скрыть анкету', exact: true }).click();
  try {
    await expect(owner.getByText('Показ приостановлен')).toBeVisible();
    if (!localApi) await logout(page);
    await login(page, 'student');
    await page.goto('/me/tutors');
    const card = page.locator('.trk-card').filter({ hasText: 'Екатерина Морозова' });
    await expect(card).toBeVisible();
    await page.reload();
    await expect(card).toBeVisible();
    const profile = card.getByRole('link', { name: 'Анкета', exact: true });
    await expect(profile).toHaveCount(0);
    await expect(card.getByText('Анкета сейчас недоступна')).toBeVisible();
    const chat = card.getByRole('link', { name: 'Открыть переписку' });
    await chat.focus();
    await expect(chat).toBeFocused();
    await expect(chat).toBeInViewport();
    expect((await chat.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/me\/chats\/c-1$/);
    await expect(page.locator('.tg-main')).toContainText('Отлично, тогда до четверга!');
    await expect(page.locator('.tg-head a[href*="/teachers/"]')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  } finally {
    if (!localApi) {
      await logout(page);
      await login(page, 'tutor');
      await page.goto('/tutor/profile');
    }
    await owner.getByRole('button', { name: 'Возобновить показ' }).click();
    await expect(owner.getByText('Видна ученикам', { exact: true })).toBeVisible();
    if (localApi) await owner.close();
    else await logout(page);
  }
  if (!localApi) await login(page, 'student');
  await page.goto('/me/tutors');
  const restored = page.locator('.trk-card').filter({ hasText: 'Екатерина Морозова' });
  await expect(restored.getByRole('link', { name: 'Написать' })).toBeVisible();
  await restored.getByRole('link', { name: 'Анкета', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Екатерина Морозова' })).toBeVisible();
});
