import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('выходной показывает конфликт до сохранения и оставляет запись действующей', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  await page.getByRole('button', { name: /^16 января/ }).click();
  await page.getByRole('button', { name: 'Выходной', exact: true }).click();
  await expect(page.getByText('Записи вне новых рабочих часов')).toBeVisible();
  const link = page.getByRole('link', { name: /16 января,.*Ольга/ });
  await expect(link).toHaveAttribute('href', '/tutor/lessons/l-1');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('button', { name: '16 января, выходной', exact: true })).toBeVisible();
  await link.click();
  await expect(page.getByText(/Запись подтверждена\. Видеозвонка на платформе нет/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Войти в урок' })).toHaveCount(0);
});
