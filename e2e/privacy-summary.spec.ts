import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('Ограничения видны до ввода пароля и не требуют отправки запроса', async ({ page }, info) => {
  await login(page, 'student');
  await page.goto('/me/account/settings?section=privacy');
  await expect(page.getByRole('heading', { name: 'Управление данными' })).toBeVisible({timeout:30000});
  const copy = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Копия данных' }) }).last();
  const deletion = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Удаление аккаунта' }) }).last();
  const download = copy.getByRole('button', { name: 'Скачать основные данные' });
  const remove = deletion.getByRole('button', { name: 'Запросить удаление аккаунта' });
  await expect(download).toBeDisabled();
  await expect(remove).toBeDisabled();
  await expect(copy.getByText(/Без переписки, истории уроков, документов и чужих данных/)).toBeVisible();
  await expect(deletion.getByText(/не удаляет аккаунт сразу.*занятия нужно провести или отменить/)).toBeVisible();
  if (process.env.PRIVACY42_PROOF) await page.screenshot({path: process.env.PRIVACY42_PROOF+'/after-'+(info.project.name==='phone'?'390':'1440')+'.png',fullPage:true});
  await copy.getByText('Что входит в файл').click();
  await expect(copy.getByText(/отметка о принятии правил/)).toBeVisible();
  await deletion.getByText('Что будет после запроса').click();
  await expect(deletion.getByText('Вы получите номер запроса.')).toBeVisible();
  await page.getByLabel('Текущий пароль', { exact: true }).fill('synthetic-only');
  await expect(download).toBeEnabled();
  await expect(remove).toBeEnabled();
});
