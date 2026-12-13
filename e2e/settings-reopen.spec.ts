import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  for (const role of ['student', 'tutor'] as const) {
    test(`Настройки: повторное открытие без старой ошибки, ${role}, ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'ширины задаются явно');
      await page.setViewportSize({ width, height });
      await login(page, role);
      await page.goto(role === 'student' ? '/me/account/settings' : '/tutor/account/settings');
      const open = page.getByRole('button', { name: 'Сменить пароль' });
      await open.click();
      const current = page.getByLabel('Текущий пароль');
      const next = page.getByLabel('Новый пароль');
      await current.fill('wrong-for-test');
      await next.fill('New-pass-test-1234!');
      await next.press('Enter');
      const error = page.getByText('Текущий пароль указан неверно', { exact: true });
      await expect(error).toBeVisible();
      await page.getByRole('button', { name: 'Назад к настройкам', exact: true }).click();
      await open.click();
      await expect(current).toHaveValue('');
      await expect(next).toHaveValue('');
      await expect(error).toHaveCount(0, { timeout: 1000 });
      await expectNoHorizontalScroll(page);
    });
  }
}
