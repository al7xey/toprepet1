import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('репетитор может приостановить и возобновить показ анкеты', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile');
  await page.getByRole('button', { name: 'Скрыть анкету', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Скрыть анкету', exact: true }).click();
  await expect(page.getByText('Показ приостановлен')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Показ приостановлен')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Открыть как ученик' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Возобновить показ' }).click();
  await expect(page.getByText('Видна ученикам', { exact: true })).toBeVisible();
});

for (const role of ['student', 'tutor'] as const) {
  test(`управление данными для ${role}: пароль и номер заявки`, async ({ page }) => {
    await login(page, role);
    await page.goto(role === 'student' ? '/me/account/settings' : '/tutor/account/settings');
    await expect(page.getByText('Уведомления на почту')).toHaveCount(0);
    await page.getByRole('button', { name: 'Управление данными' }).click();
    await expect(page.getByRole('heading', { name: 'Управление данными' })).toBeVisible();
    await expect(page.getByText('Это не полная выгрузка', { exact: false })).toBeVisible();
    await expect(page.getByText('Отправка запроса не удаляет аккаунт сразу', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Скачать основные данные' })).toBeDisabled();
    await page.getByLabel('Текущий пароль').fill('demo');
    const downloadPending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Скачать основные данные' }).click();
    expect((await downloadPending).suggestedFilename()).toBe('toprepet-account.json');
    await page.getByLabel('Текущий пароль').fill('demo');
    await page.getByRole('button', { name: 'Запросить удаление аккаунта' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Отправить запрос' }).click();
    const receipt = page.getByText(/Запрос принят\. Номер: (?:DEMO-)?D-/);
    await expect(receipt).toBeVisible();
    const recorded = await receipt.textContent();
    await page.reload();
    await expect(receipt).toHaveText(recorded!);
    await expect(page.getByRole('button', { name: 'Запросить удаление аккаунта' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Назад к настройкам' }).click();
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    const otherRole = role === 'student' ? 'tutor' : 'student';
    await login(page, otherRole);
    await page.goto(otherRole === 'student'
      ? '/me/account/settings?section=privacy'
      : '/tutor/account/settings?section=privacy');
    await expect(page.getByRole('heading', { name: 'Управление данными' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Запросить удаление аккаунта' })).toBeVisible();
    await expect(receipt).toHaveCount(0);
  });
}


test('условия для репетиторов не обещают удаление при скрытии анкеты', async ({ page }) => {
  await page.goto('/legal/tutor-terms/');
  const section = page.locator('#status');
  await expect(section.getByText('Это приостанавливает показ новым ученикам', { exact: false })).toBeVisible();
  await expect(section.getByText('отдельный запрос, который не удаляет аккаунт или анкету сразу', { exact: false })).toBeVisible();
  await expect(section.getByRole('link', { name: 'Моя анкета', exact: false })).toHaveAttribute('href', '/tutor/profile');
  await expect(section.getByRole('link', { name: 'Управление данными', exact: false })).toHaveAttribute('href', '/tutor/account/settings?section=privacy');
  await login(page, 'tutor');
  await page.goto('/tutor/account/settings?section=privacy');
  await expect(page.getByRole('heading', { name: 'Управление данными' })).toBeVisible();
  await expect(page.getByText('Это не полная выгрузка', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Скачать основные данные' })).toBeDisabled();
});
