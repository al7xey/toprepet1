import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const via of ['ссылку', 'историю браузера']) {
  test(`репетитор возвращается в прошедшие уроки через ${via}`, async ({
    page,
  }) => {
    await login(page, 'tutor');
    await page.goto('/tutor/lessons');
    const past = page.getByRole('tab', { name: 'Прошедшие' });
    const upcoming = page.getByRole('tab', { name: 'Предстоящие' });
    await expect(upcoming).toHaveAttribute('aria-selected', 'true');
    await past.press('Enter');
    await expect(past).toHaveAttribute('aria-selected', 'true');
    const first = page.locator('main .trk-lesson-link').first();
    await expect(first).toBeVisible();
    const href = await first.getAttribute('href');
    if (!href) throw new Error('Нет ссылки на урок');
    await first.press('Enter');
    await expect(page).toHaveURL(new RegExp(href + '$'));
    const back = page.locator('main .trk-back');
    await expect(back).toBeVisible();
    if (via === 'ссылку') await back.press('Enter');
    else await page.goBack();
    await expect(first).toBeVisible();
    await expect(past).toHaveAttribute('aria-selected', 'true');
    await expect(first).toHaveAttribute('href', href);
    await expectNoHorizontalScroll(page);
    await page.reload();
    await expect(past).toHaveAttribute('aria-selected', 'true');
    await expect(first).toHaveAttribute('href', href);
    await upcoming.press('Enter');
    await expect(upcoming).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/\/tutor\/lessons$/);
  });
}
