import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.describe('Desktop tutor profile', () => {
  test.skip(({ isMobile }) => isMobile, 'The desk profile starts at 961px.');
  for (const width of [961, 980, 1280, 1440, 1920]) {
    test(`identity and booking at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/teachers/ekaterina-morozova/');
      await expect(page.getByRole('heading', { name: 'Екатерина Морозова' })).toBeVisible();
      await expect(page.locator('.trh-pf-photo')).toBeVisible();
      const contact = page.getByRole('button', { name: 'Написать', exact: true });
      const schedule = page.getByRole('region', { name: 'Расписание занятий' });
      await expect(contact).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Поделиться', exact: true }).first()).toBeVisible();
      const jump = page.getByRole('button', { name: 'Расписание', exact: true });
      if (width <= 1080) {
        await jump.press('Enter');
        await expect(schedule).toBeFocused();
      } else {
        await expect(schedule).toBeInViewport();
      }
      const slot = schedule.locator('.slot:not([disabled])').first();
      await expect(slot).toBeVisible();
      const selectedDate = schedule.locator('.date.sel');
      await expect(selectedDate).toBeVisible();
      await expect(selectedDate).toHaveCSS('color', 'rgb(39, 33, 31)');
      await expect(selectedDate).toHaveCSS('box-shadow', 'none');
      const book = page.getByRole('link', { name: 'Записаться на урок' });
      await expect(book).not.toHaveAttribute('href', /[?&]start=/);
      await slot.click();
      await expect(book).toHaveAttribute('href', /[?&]start=/);
      await expectNoHorizontalScroll(page);
    });
  }

  test('a narrow desktop workspace keeps direct messaging available', async ({ page }) => {
    await page.setViewportSize({ width: 980, height: 900 });
    await login(page, 'student');
    await page.goto('/teachers/ekaterina-morozova/');
    await expect(page.locator('.trk-sidebar')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Написать', exact: true }).click();
    await expect(page).toHaveURL(/\/me\/chats\//);
    await expect(page.getByRole('textbox', { name: 'Сообщение' })).toBeVisible();
  });
});
