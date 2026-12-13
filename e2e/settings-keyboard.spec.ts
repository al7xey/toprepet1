import { expect, test } from '@playwright/test';
import { ACCOUNTS, expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const viewports = [
  { width: 320, height: 568 }, { width: 390, height: 844 },
  { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 },
];

test.describe('настройки аккаунта с клавиатуры', () => {
  for (const [i, viewport] of viewports.entries()) {
    const { width } = viewport;
    test(`TRD-379 TRD-443: сохранение имени и пароля на ширине ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'ширины задаются явно');
      const role = i % 2 ? 'tutor' : 'student';
      const url = role === 'tutor' ? '/tutor/account/settings' : '/me/account/settings';
      const name = `Проверочный аккаунт ${width}`;
      const changed = 'Test-only-new-password-123!';
      await page.setViewportSize(viewport);
      await login(page, role);
      await page.goto(url);
      await page.getByRole('button', { name: 'Личные данные' }).click();
      const nameField = page.getByRole('textbox', { name: 'Имя', exact: true });
      await nameField.fill(' ');
      await nameField.press('Enter');
      await expect(nameField).toBeFocused();
      await expect(nameField).toHaveAccessibleDescription('Введите имя');
      await nameField.fill(name);
      await nameField.press('Enter');
      await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: 'Личные данные' }).click();
      await expect(nameField).toHaveValue(name);
      await expectNoHorizontalScroll(page);
      await page.getByRole('button', { name: 'Назад', exact: true }).click();

      await page.getByRole('button', { name: 'Сменить пароль' }).click();
      const current = page.getByLabel('Текущий пароль');
      const next = page.getByLabel('Новый пароль');
      await expect(current).toHaveAttribute('autocomplete', 'current-password');
      await expect(next).toHaveAttribute('autocomplete', 'new-password');
      await next.press('Enter');
      await expect(current).toBeFocused();
      await expect(current).toHaveAccessibleDescription('Введите текущий пароль');
      await current.fill('wrong-for-test');
      await next.fill(changed);
      await next.press('Enter');
      await expect(page.getByRole('alert')).toHaveText('Текущий пароль указан неверно');
      await expect(next).toHaveValue(changed);
      await expectNoHorizontalScroll(page);
      await current.fill('demo');
      await next.press('Enter');
      await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Выйти', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Выйти', exact: true }).click();
      await expect(page).toHaveURL(/\/$/);
      await page.goto('/login');
      await page.getByLabel('Почта', { exact: true }).fill(ACCOUNTS[role]);
      const loginPassword = page.getByLabel('Пароль', { exact: true });
      await loginPassword.fill('demo');
      await loginPassword.press('Enter');
      await expect(page.getByText('Неверная почта или пароль', { exact: true })).toBeVisible();
      await loginPassword.fill(changed);
      await loginPassword.press('Enter');
      await expect(page).not.toHaveURL(/\/login/);
      await page.goto(url + '?section=data');
      await expect(nameField).toHaveValue(name);
      await expectNoHorizontalScroll(page);
    });
  }
});
