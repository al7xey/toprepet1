import { expect, test } from '@playwright/test';
import { login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('жалоба не закрывается на середине отправки и возвращает фокус после ответа', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const opener = page.getByRole('button', { name: 'Пожаловаться на диалог' });
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Пожаловаться на диалог' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-labelledby', /.+/);
  await dialog.getByLabel('Причина жалобы').fill('Локальная проверка отправки обращения');
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await dialog.getByRole('button', { name: 'Отправить жалобу' }).press('Enter');
  await expect(dialog.getByRole('button', { name: 'Закрыть' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.clock.runFor(2500);
  await page.clock.resume();
  const result = page.getByRole('dialog', { name: 'Жалоба отправлена' });
  await expect(result).toBeVisible();
  await result.getByRole('button', { name: 'Готово' }).press('Enter');
  await expect(opener).toBeFocused();
});

test('телефон: отменённый свайп не прячет диалог', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Мобильный жест закрытия');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  const dialog = page.getByRole('dialog', { name: 'Пожаловаться на диалог' });
  await expect(dialog).toBeVisible();
  await dialog.evaluate((node) => {
    const target = node.querySelector('h2')!;
    const touch = (type: string, y: number) => {
      // WebKit exposes touch events without a constructible Touch object.
      // The handler only consumes the touches list; native swipes need device QA.
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: [{ clientY: y }] });
      target.dispatchEvent(event);
    };
    touch('touchstart', 100);
    touch('touchmove', 260);
  });
  await expect.poll(() => dialog.evaluate((node) => node.style.transform)).toBe('translateY(160px)');
  await dialog.dispatchEvent('touchcancel');
  await expect.poll(() => dialog.evaluate((node) => node.style.transform)).toBe('');
  await expect(dialog.getByLabel('Причина жалобы')).toBeInViewport();
  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toHaveCount(0);
});

test('длинный заголовок диалога не сдвигает крестик за край', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { level: 2 }).evaluate(e => { e.textContent = 'ДлинноеНазвание'.repeat(12); });
  const close = dialog.getByRole('button', { name: 'Закрыть' });
  await expect(close).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await close.click();
  await expect(dialog).toHaveCount(0);
});
