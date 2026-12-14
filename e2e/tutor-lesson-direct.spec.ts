import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const [id, action, name, reason] of [
  ['l-4', 'завершён'],
  ['l-1', 'отменён', 'Отменить урок', 'Заболел(а)'],
  ['l-2', 'отклонён', 'Отклонить', 'Это время занято'],
] as const) {
  test(`TRD-208: репетитор возвращается к нужному уроку по прямой ссылке, урок ${action}`, async ({
    page,
    baseURL,
  }) => {
    test.skip(
      !!process.env.E2E_API_URL ||
        !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/.test(
          baseURL ?? '',
        ),
      'Только локальная демоверсия',
    );
    await login(page, 'tutor');
    const href = '/tutor/lessons/' + id;
    await page.goto(href);
    const back = page.locator('main a.trk-back');
    if (name && reason) {
      await expect(back).toHaveAttribute('href', '/tutor/lessons');
      await page
        .getByRole('main')
        .getByRole('button', { name, exact: true })
        .press('Enter');
      const modal = page.getByRole('dialog');
      await modal
        .getByRole('button', { name: reason, exact: true })
        .press('Enter');
      await modal.getByRole('button', { name, exact: true }).press('Enter');
      await expect(modal).toBeHidden();
    }
    await back.focus();
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport();
    await expectNoHorizontalScroll(page);
    await back.press('Enter');
    const past = page.getByRole('tab', { name: 'Прошедшие' });
    const target = page.locator(`main a.trk-lesson-link[href="${href}"]`);
    await expect(past).toHaveAttribute('aria-selected', 'true');
    await expect(target).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.reload();
    await expect(past).toHaveAttribute('aria-selected', 'true');
    await expect(target).toBeVisible();
    await target.press('Enter');
    await expect(back).toHaveAttribute('href', '/tutor/lessons?scope=past');
  });
}
