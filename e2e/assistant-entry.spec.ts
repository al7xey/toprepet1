import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const role of ['admin', 'tutor', 'student', 'guest'] as const) {
  test('Публичные разборы → помощник: ' + role, async ({ page }) => {
    if (role !== 'guest') await login(page, role);
    await page.goto('/learn/');
    const main = page.getByRole('main');
    const ask = main.getByRole('link', { name: 'Спросить ИИ' });
    await ask.press('Enter');
    if (role === 'student') {
      await expect(page).toHaveURL(/\/me\/chats\/assistant$/);
      await expect(
        main.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' }),
      ).toBeVisible();
    } else if (role === 'guest') {
      await expect(main.getByRole('heading', { name: 'Чем помочь с учёбой?' })).toBeVisible();
      await main.getByRole('button', { name: 'Как найти процент от числа?' }).click();
      await expect(page.locator('.guest-message.assistant')).toHaveCount(0);
      await expect(page.locator('.guest-compose textarea')).toHaveValue('Как найти процент от числа?');
      await page.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
      await expect(main.locator('.guest-message.assistant')).toContainText('Процент');
      const loginLink = main.getByRole('link', { name: 'Войти, чтобы прикрепить фото', exact: true });
      await expect(loginLink).toHaveAttribute('href', '/login?next=%2Fme%2Fchats%2Fassistant');
      await loginLink.press('Enter');
      await expect(page.locator('input[type=email]')).toBeVisible();
    } else {
      await expect(main.getByText('ИИ-помощник доступен ученикам')).toBeVisible();
      await page.reload();
      await expect(main.getByText('ИИ-помощник доступен ученикам')).toBeVisible();
      await expectNoHorizontalScroll(page);
      const link = main.getByRole('link').first();
      await link.focus();
      await expect(link).toBeInViewport({ ratio: 0.99 });
      const label = await link.innerText();
      const href = await link.getAttribute('href');
      await page.keyboard.press('Enter');
      const target = role === 'admin' ? '/admin/disputes' : '/tutor/pro-materials';
      await expect(page).toHaveURL(new RegExp(target + '$'));
      expect({ label, href }).toEqual({
        label: role === 'admin' ? 'К спорам' : 'К материалам Pro',
        href: target,
      });
    }
    await expectNoHorizontalScroll(page);
  });
}
