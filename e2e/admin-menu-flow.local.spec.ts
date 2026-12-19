import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }, { width: 667, height: 375 }]) {
  test.describe('Кабинет администратора ' + viewport.width, () => {
    test.use({ viewport });
    test('из меню доступны очереди, поиск, просмотр анкеты и метрики', async ({ page, baseURL }) => {
      test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.E2E_API_URL ?? ''), 'Только изолированный Django с тестовым администратором');
      await page.goto('/');
      await expect(page.locator('header .logo').first()).toBeVisible();
      const login = page.getByRole('link', { name: 'Войти', exact: true }).first();
      if (!await login.isVisible()) await page.getByRole('button', { name: 'Открыть меню' }).click();
      await page.locator('a[href="/login"]:visible').first().press('Enter');
      await page.getByLabel('Почта', { exact: true }).fill('admin@toprepet.ru');
      await page.getByLabel('Пароль', { exact: true }).fill('demo');
      await page.locator('main button[type=submit]').click();
      await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
      await expect(page.getByRole('heading', { name: 'Жалобы на чаты' })).toBeVisible();
      await expectNoHorizontalScroll(page);
      for (const [label, heading] of [['Отмены','Отмены'], ['Отзывы','Отзывы на проверке'], ['Документы','Проверка документов'], ['Анкеты','Анкеты репетиторов']]) {
        await page.getByRole('link', { name: label, exact: true }).first().click();
        await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
        await expectNoHorizontalScroll(page);
      }
      const search = page.getByLabel('Поиск анкеты');
      await search.fill('неттакогоимени'.repeat(12));
      const reset = page.getByRole('button', { name: 'Показать все анкеты' });
      await expect(reset).toBeVisible();
      await reset.press('Enter');
      const first = page.getByRole('button', { name: /Открыть анкету:/ }).first();
      await expect(first).toBeFocused();
      await first.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByText('Содержание анкеты', { exact: true }).click();
      await expectNoHorizontalScroll(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(first).toBeFocused();
      const metrics = page.getByRole('link', { name: 'Метрики', exact: true }).first();
      if (!await metrics.isVisible()) await page.getByLabel('Администратор', { exact: true }).first().click();
      await metrics.click();
      await expect(page.getByRole('region', { name: 'Люди', exact: true })).toBeVisible();
      await expectNoHorizontalScroll(page);
    });
  });
}
