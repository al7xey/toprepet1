import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const role of ['admin', 'tutor', 'student', 'guest'] as const) {
  test('Публичные разборы → помощник: ' + role, async ({ page }) => {
    if (role !== 'guest') await login(page, role);
    await page.goto('/learn/');
    const main = page.getByRole('main');
    const ask = main.getByRole('link', { name: 'Спросить ИИ', exact: true });
    await expect(ask).toHaveAttribute('href', '/assistant');
    await ask.press('Enter');
    if (role === 'student') {
      await expect(page).toHaveURL(/\/me\/chats\/assistant$/);
      await expect(
        main.getByRole('textbox', { name: 'Сообщение Ai-репету' }),
      ).toBeVisible();
    } else if (role === 'guest') {
      const loginLink = main.getByRole('link', { name: 'Войти', exact: true });
      await expect(loginLink).toHaveAttribute(
        'href',
        '/login?next=%2Fme%2Fchats%2Fassistant',
      );
      await expect(
        main.getByRole('link', { name: 'Зарегистрироваться' }),
      ).toHaveAttribute('href', '/signup?next=%2Fme%2Fchats%2Fassistant');
      await loginLink.press('Enter');
      await expect(page.locator('input[type=email]')).toBeVisible();
    } else {
      await expect(main.getByText('Ai-репет доступен ученикам')).toBeVisible();
      await page.reload();
      await expect(main.getByText('Ai-репет доступен ученикам')).toBeVisible();
      await expectNoHorizontalScroll(page);
      const link = main.getByRole('link').first();
      await link.focus();
      await expect(link).toBeInViewport({ ratio: 0.99 });
      const label = await link.innerText();
      const href = await link.getAttribute('href');
      await page.keyboard.press('Enter');
      const target = role === 'admin' ? '/admin/disputes' : '/tutor/lessons';
      await expect(page).toHaveURL(new RegExp(target + '$'));
      expect({ label, href }).toEqual({
        label: role === 'admin' ? 'К спорам' : 'К урокам',
        href: target,
      });
    }
    await expectNoHorizontalScroll(page);
  });
}
