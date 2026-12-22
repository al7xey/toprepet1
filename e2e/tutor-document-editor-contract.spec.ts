import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('выход из редактора и шаг назад ведут в разные места; файл не публичен', async ({page}) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Локальная демоанкета без запросов на публикацию');
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=5');
  const upload = page.getByLabel('Загрузить документ');
  await expect(upload).toHaveAttribute('accept', '.pdf,.jpg,.jpeg,.png,.webp');
  await expect(page.getByText('После проверки в анкете появится только отметка. Файл виден вам и администратору.')).toBeVisible();
  const close = page.getByRole('link',{name:'Выйти из редактирования'});
  await expect(close.locator('svg')).toHaveAttribute('data-icon','x');
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  await expect(page).toHaveURL(/step=4/);
  await close.click();
  await expect(page).toHaveURL(/\/tutor\/profile\/?$/);
  await page.goto('/tutor/documents');
  await expect(page.getByLabel('Загрузить документ')).toHaveAttribute('accept', '.pdf,.jpg,.jpeg,.png,.webp');
});
