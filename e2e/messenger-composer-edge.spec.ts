import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const layouts = [
  { width: 1024, height: 768, project: 'desktop' },
  { width: 1440, height: 900, project: 'desktop' },
  { width: 390, height: 844, project: 'phone' },
] as const;

for (const { width, height, project } of layouts) {
  for (const role of ['student', 'tutor'] as const) {
    test(`переписка ${role}: один край поля и клавиатурный фокус, ${width}×${height}`, async ({ page, baseURL }, info) => {
      test.skip(info.project.name !== project, 'Проект задаёт мышь или сенсорный ввод');
      test.skip(!!process.env.E2E_API_URL, 'Два синтетических пользователя из локального демо');
      await page.setViewportSize({ width, height });
      await page.route('**/*', (route) => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
      await login(page, role);
      const base = role === 'tutor' ? '/tutor/chats' : '/me/chats';
      await page.locator(`a[href="${base}"]:visible`).first().click();
      await page.getByRole('navigation', { name: 'Список переписок' }).getByRole('link').first().click();
      await expect(page.getByRole('log')).toBeVisible();
      const row = page.locator('.tg-pair .tr-chat-entry');
      const field = page.getByRole('textbox', { name: 'Сообщение', exact: true });
      const back = page.getByRole('link', { name: 'Назад к списку', exact: true });
      const send = page.getByRole('button', { name: 'Отправить', exact: true });
      await expect(row).toHaveCSS('box-shadow', 'none');
      await expect(row).toHaveCSS('background-color','rgb(255, 255, 255)');
      await expect(row).toHaveCSS('background-image','none');
      await expect(row).toHaveCSS('backdrop-filter','none');
      await expect(row).toHaveCSS('border-top-color', 'rgb(164, 164, 171)');
      await expect(send).toBeHidden();
      const attachment = page.getByRole('button', { name: 'Прикрепить фото', exact: true });
      await expect(attachment).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await attachment.focus();
      await page.keyboard.press('Tab');
      await expect(field).toBeFocused();
      await expect(row).toHaveCSS('outline-style', 'solid');
      // Chromium rounds the painted CSS outline under the app's 112% desktop zoom.
      const focus = await row.evaluate((element) => {
        const style = getComputedStyle(element);
        return { width: parseFloat(style.outlineWidth), offset: parseFloat(style.outlineOffset) };
      });
      expect(focus.width).toBeGreaterThanOrEqual(1.7);
      expect(focus.width).toBeLessThanOrEqual(2.1);
      expect(focus.offset).toBeCloseTo(-2, 1);
      await expect(row).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
      await expect(row).toHaveCSS('box-shadow', 'none');
      await expect(field).toBeInViewport({ ratio: 1 });
      await field.fill('Проверочный черновик, не отправлять.');
      await expect(send).toBeEnabled();
      await expectNoHorizontalScroll(page);
      const b = await back.boundingBox();
      const r = await row.boundingBox();
      expect(b!.x + b!.width).toBeLessThan(r!.x + r!.width / 2);
      await back.press('Enter');
      await expect(page).toHaveURL(new RegExp(`${base}/?$`));
      await expect(page.getByRole('navigation', { name: 'Список переписок' })).toBeVisible();
    });
  }
}
