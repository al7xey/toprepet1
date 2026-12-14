import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.use({ timezoneId: 'Europe/Moscow' });

test('Отказ от записи: после закрытия причина сброшена, видны ученик и дата', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/lessons/l-2');
  const open = page
    .getByRole('main')
    .getByRole('button', { name: 'Отклонить', exact: true });
  const modal = page.getByRole('dialog', { name: 'Отклонить запись?' });
  const decline = modal.getByRole('button', { name: 'Отклонить', exact: true });
  const close = modal.getByRole('button', { name: 'Не отклонять' });
  await open.press('Enter');
  await modal.getByRole('button', { name: 'Другое' }).press('Enter');
  await modal.locator('textarea').fill('Я перепутал время');
  await expect(decline).toBeEnabled();
  await close.press('Enter');
  await expect(modal).toBeHidden();
  await expect(open).toBeFocused();
  await open.press('Enter');
  await expect(modal).toBeVisible();
  await expect(decline).toBeDisabled();
  await expect(modal.locator('textarea')).toHaveCount(0);
  await expect(modal.getByText(/Ольга.*18 янв.*19:00 МСК/)).toBeInViewport({
    ratio: 1,
  });
  await expectNoHorizontalScroll(page);
  await modal.getByRole('button', { name: 'Это время занято' }).press('Enter');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(open).toBeFocused();
  await open.press('Enter');
  await expect(decline).toBeDisabled();
  await modal
    .getByRole('button', { name: 'Не веду этот предмет' })
    .press('Enter');
  await decline.scrollIntoViewIfNeeded();
  await expect(decline).toBeInViewport({ ratio: 1 });
  await decline.press('Enter');
  await expect(modal).toBeHidden();
  await expect(
    page.getByText('Вы отклонили запись: Не веду этот предмет.'),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('Вы отклонили запись: Не веду этот предмет.'),
  ).toBeVisible();
});
