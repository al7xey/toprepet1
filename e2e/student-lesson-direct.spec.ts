import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const cancel of [false, true]) {
  const scenario = cancel
    ? 'после отмены'
    : 'из завершённого урока без истории';
  test(`ученик видит свой урок в списке при возврате ${scenario}`, async ({
    page,
    baseURL,
  }) => {
    test.skip(
      !!process.env.E2E_API_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),
      'Отмена только синтетического урока в локальной демоверсии',
    );
    await login(page, 'student');
    const href = cancel ? '/me/lessons/l-1' : '/me/lessons/l-4';
    await page.goto(href);
    const back = page.locator('main .trk-back');
    if (cancel) {
      await expect(back).toHaveAttribute('href', '/me/lessons');
      await page.getByRole('button', { name: 'Отменить урок' }).click();
      const dialog = page.getByRole('dialog', { name: 'Отменить урок?' });
      await dialog.getByText('Изменились планы', { exact: true }).click();
      await dialog.getByRole('button', { name: 'Отменить урок' }).click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByText('Урок отменён: Изменились планы.'),
      ).toBeVisible();
    }
    await back.scrollIntoViewIfNeeded();
    await expect(back).toBeInViewport({ ratio: 1 });
    await back.click();
    await expect(page.locator('main .trk-lesson-link').first()).toBeVisible();
    const tab = page.getByRole('tab', { name: 'Прошедшие' });
    const row = page.locator(`main .trk-lesson-link[href="${href}"]`);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(row).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.reload();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(row).toBeVisible();
  });
}
