import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.beforeEach(async ({ baseURL, page }) => {
  test.skip(
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') ||
      !!process.env.E2E_API_URL,
    'Локальная демоверсия',
  );
  await page
    .context()
    .route('**/*', (route) =>
      baseURL === new URL(route.request().url()).origin
        ? route.continue()
        : route.abort(),
    );
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
});

for (const weekly of [false, true]) {
  test(
    (weekly ? 'Неделя' : 'Даты') +
      ': при закрытии в 23:00 новое окно не пересекается с вечерним',
    async ({ page }, info) => {
      const open = async () => {
        await page
          .getByRole('tab', { name: weekly ? 'Неделя' : 'Даты' })
          .press('Enter');
        if (!weekly) {
          await page
            .getByRole('button', { name: 'Следующий месяц' })
            .press('Enter');
          await page
            .locator('.trk-month-day')
            .filter({ hasText: /^8$/ })
            .press('Enter');
        }
      };
      await open();
      if (!weekly)
        await page
          .getByRole('button', { name: 'Заменить часы' })
          .press('Enter');
      const panel = page
        .locator(weekly ? '.trk-weekday' : '.trk-day-windows')
        .first();
      const selects = panel.locator('select');
      await selects.nth(1).selectOption('23:00');
      await selects.first().selectOption('05:00');
      const add = panel.getByRole('button', {
        name: weekly ? 'Добавить время' : 'Добавить окошко',
      });
      await expect(add).toBeDisabled();
      await selects.first().selectOption('17:00');
      await add.press('Enter');
      await expect(selects).toHaveCount(4);
      await panel.evaluate((el) =>
        el.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      await page.screenshot({ path: info.outputPath('intervals.png') });
      await expect(panel.getByRole('alert')).toHaveCount(0);
      await expect(selects.first()).toHaveValue('15:00');
      await expect(selects.nth(1)).toHaveValue('17:00');
      await expect(selects.nth(2)).toHaveValue('17:00');
      await expect(selects.nth(3)).toHaveValue('23:00');
      await expectNoHorizontalScroll(page);
      const save = page.getByRole('button', {
        name: weekly ? 'Сохранить расписание' : 'Сохранить',
        exact: true,
      });
      await save.press('Enter');
      await expect(save).toBeDisabled();
      await expect(
        page.getByText(weekly ? 'Расписание сохранено' : 'Сохранено', {
          exact: true,
        }),
      ).toBeVisible();
      await page.reload();
      await open();
      await expect(selects).toHaveCount(4);
      await expect(selects.first()).toHaveValue('15:00');
      await expect(selects.nth(1)).toHaveValue('17:00');
      await expect(selects.nth(2)).toHaveValue('17:00');
      await expect(selects.nth(3)).toHaveValue('23:00');
      await expectNoHorizontalScroll(page);
    },
  );
}
