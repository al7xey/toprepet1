import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('недоступная запись сохраняет название страницы и предлагает перейти к репетиторам', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Предпросмотр недоступной записи на локальной демобазе');
  await login(page, 'student');
  await page.goto('/book/nonexistent-demo-tutor');
  await expect(page.getByRole('heading', { name: 'Запись на урок', exact: true })).toBeVisible();
  const unavailable = page.getByRole('alert');
  await expect(unavailable).toContainText('Запись недоступна');
  await expect(unavailable.getByRole('link', { name: 'К репетиторам' })).toHaveAttribute('href', '/teachers');
  await expectNoHorizontalScroll(page);
});

test('устаревшая ссылка почты: один уровень стекла и понятный выход', async ({ page }) => {
  await page.goto('/auth/verify');
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Не удалось подтвердить почту');
  await expect(page.getByRole('alert')).toContainText('Ссылка устарела');
  const signIn = page.getByRole('link', { name: 'Войти и запросить код', exact: true });
  await expect(signIn).toHaveAttribute('href', '/login');
  await expect(signIn).toHaveCSS('text-decoration-line', 'underline');
  await expect(page.locator('header a[href="/login"]:visible')).toHaveCount(0);
  await expect(page.locator('.trk-auth-card .trk-empty')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('отклик репетитора: прямая оплата, визуальное время и восстановление фокуса', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Демоданные заявок и времени');
  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  await page.getByRole('button', { name: 'Откликнуться', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Отклик на заявку' });
  const price = dialog.getByLabel('Ваша цена за урок, ₽');
  const message = dialog.getByLabel('Сообщение ученику');
  const send = dialog.getByRole('button', { name: 'Отправить', exact: true });
  await price.fill('1400');
  await expect(price).toHaveValue('1400');
  await expect(dialog.getByText('Учебный отклик: только в этом браузере.', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Вы получите', { exact: true })).toHaveCount(0);
  await send.click();
  await expect(message).toBeFocused();
  await expect(dialog.getByText('Напишите ученику сообщение', { exact: true })).toBeVisible();
  await expect(dialog.getByText('0 из 2000 символов', { exact: true })).toBeVisible();
  const slot = dialog.locator('.slot:enabled').first();
  await slot.click();
  await expect(slot).toHaveAttribute('aria-pressed', 'true');
  await expect(slot).toHaveCSS('background-image', 'none');
  const chosen = dialog.getByRole('list', {name:'Выбранное время'});
  const choice = chosen.getByRole('button', {name:/^Убрать/}).first();
  await chosen.locator('.trh-applied-label').first().click();
  await expect(choice).toBeVisible();
  await expect.poll(async () => Math.round((await choice.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await expect(choice).toHaveAccessibleName(/^Убрать/);
  await expectNoHorizontalScroll(page);
});

test('жалоба в чате: предупреждение у поля и счётчик видны вместе', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Пожаловаться на диалог' });
  const reason = dialog.getByLabel('Причина жалобы');
  await reason.fill('я'.repeat(301));
  await expect(reason).toHaveAccessibleDescription('Сократите текст до 300 символов.');
  await expect(dialog.getByText('301 из 300 символов', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Отправить жалобу' })).toBeDisabled();
  await reason.fill('Сообщение для проверки.');
  await expect(dialog.getByRole('button', { name: 'Отправить жалобу' })).toBeEnabled();
  await expectNoHorizontalScroll(page);
});
