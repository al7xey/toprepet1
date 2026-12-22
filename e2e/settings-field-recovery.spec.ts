import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('ошибка имени исчезает при начале исправления', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/account/settings?section=data');
  const name = page.getByRole('textbox', { name: 'Имя', exact: true });
  await name.fill(' ');
  await name.press('Enter');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.fill('Проверочное имя');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
});

test('после запроса удаления фокус остаётся на номере обращения', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/account/settings?section=privacy');
  await page.getByLabel('Текущий пароль').fill('demo');
  await page.getByRole('button', { name: 'Запросить удаление аккаунта' }).press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Отправить запрос' }).press('Enter');
  const receipt = page.getByText(/Запрос принят\. Номер:/);
  await expect(receipt).toBeFocused();
  await expect(receipt).toBeInViewport();
});

test('Длинное имя не отправляется и текст сохраняется для исправления', async ({page}) => {
  await login(page,'student');
  await page.goto('/me/account/settings?section=data');
  const name=page.getByRole('textbox',{name:'Имя',exact:true});
  const valid='А'.repeat(119)+'🟣';
  await name.fill(valid+'Я');
  await expect(name).toHaveAttribute('aria-invalid','true');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(valid+'Я');
  await expect(page.getByText('Имя должно быть не длиннее 120 символов')).toBeVisible();
  await name.fill(valid);
  await expect(name).not.toHaveAttribute('aria-invalid','true');
});
