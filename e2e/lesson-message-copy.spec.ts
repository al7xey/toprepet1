import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('Ученик может скопировать сообщение вручную без доступа к буферу', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/lessons/l-1');
  await page.reload();
  await page.getByRole('link', { name: 'Открыть переписку' }).press('Enter');
  const text = 'Отлично, тогда до четверга!';
  const actions = page.locator('.tg-msg').filter({ hasText: text }).getByRole('button', { name: 'Действия с сообщением' });
  const copy = async () => {
    await actions.press('Enter');
    await page.getByRole('menuitem', { name: 'Копировать' }).press('Enter');
  };
  for (const denied of [false, true]) {
    await page.evaluate((reject) => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: reject ? { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } : undefined,
      });
    }, denied);
    await copy();
    const field = page.getByRole('textbox', { name: 'Текст для копирования' });
    await expect(field).toHaveValue(text);
    await expect(field).toBeFocused();
    await expect.poll(() => field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(text);
    await expectNoHorizontalScroll(page);
    await page.keyboard.press('Escape');
    await expect(field).toBeHidden();
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => { document.body.dataset.copied = value; } },
    });
  });
  await copy();
  await expect(page.locator('body')).toHaveAttribute('data-copied', text);
  await expect(page.getByText('Текст скопирован', { exact: true })).toBeVisible();
});
