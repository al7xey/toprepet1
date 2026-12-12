import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.use({ timezoneId: 'Europe/Moscow' });

test('TRD-198: ученик проверяет день и репетитора, отменяется только выбранный урок', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/me/lessons');
  const first = page.locator('.trk-lesson-link[href="/me/lessons/l-1"]');
  const other = page.locator('.trk-lesson-link[href="/me/lessons/l-2"]');
  await first.waitFor({ state: 'visible', timeout: 15_000 });
  await expect(first).toHaveAccessibleName(/16 янв.*19:00 МСК/);
  await expect(other).toHaveAccessibleName(/18 янв.*19:00 МСК/);
  await first.click();
  const open = page
    .getByRole('main')
    .getByRole('button', { name: 'Отменить урок' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Отменить урок?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Екатерина Морозова');
  await expect(dialog).toContainText(/16 янв.*19:00 МСК/);
  await expectNoHorizontalScroll(page);
  await expect(
    dialog.getByText('Екатерина Морозова', { exact: false }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    dialog.getByRole('button', { name: 'Отменить урок', exact: true }),
  ).toBeDisabled();
  await dialog.getByText('Другое', { exact: true }).click();
  await dialog.locator('textarea').fill('Не сохранять после закрытия');
  const close = dialog.getByRole('button', { name: 'Не отменять' });
  await close.scrollIntoViewIfNeeded();
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(dialog).toBeHidden();
  await open.click();
  const confirm = dialog.getByRole('button', {
    name: 'Отменить урок',
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await expect(dialog.locator('textarea')).toHaveCount(0);
  await dialog.getByText('Изменились планы', { exact: true }).click();
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await confirm.click();
  await expect(dialog).toBeHidden();
  await page.goto('/me/lessons');
  await expect(other).toBeVisible({ timeout: 15_000 });
  await expect(first).toHaveCount(0);
  await page.getByRole('tab', { name: 'Прошедшие' }).click();
  await expect(first).toBeVisible();
  await expect(other).toHaveCount(0);
});
