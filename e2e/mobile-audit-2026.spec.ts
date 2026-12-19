import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('на 320px кнопка кабинета не закрывает логотип и бургер', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await login(page, 'student');
  await page.goto('/');
  const header = page.locator('.trh-public-nav .hdr');
  await expect(header).toBeVisible();
  const boxes = await header.evaluate(node => ['.logo', '.trh-actions', '.trh-burger'].map(selector => {
    const rect = node.querySelector(selector)!.getBoundingClientRect();
    return { left: rect.left, right: rect.right };
  }));
  expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].left);
  expect(boxes[1].right).toBeLessThanOrEqual(boxes[2].left);
});

test('после недоступного чанка сайт обновляется один раз и восстанавливает каталог', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/assets\/teachers-page-[^/]+\.js$/, async route => {
    attempts += 1;
    if (attempts === 1) await route.abort('failed');
    else await route.continue();
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Все анкеты', exact: true }).click();
  await expect(page.getByRole('searchbox')).toBeVisible();
  await expect(page.locator('a.tc').first()).toBeVisible();
  // Каталог может появиться из заранее отрисованной страницы раньше, чем браузер повторно запросит код.
  await expect.poll(() => attempts).toBeGreaterThanOrEqual(2);
});

test('уведомление открывает нужную заявку, после отмены доступна лента', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/notifications');
  await page.getByRole('link', { name: /Новая заявка по вашему предмету/ }).click();
  await expect(page).toHaveURL(/\/tutor\/requests\/r-2$/);
  const dialog = page.getByRole('dialog', { name: 'Отклик на заявку' });
  await expect(dialog.getByText('Взрослый, A2', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/tutor\/requests$/);
  await expect(page.getByRole('tab', { name: 'Новые заявки' })).toBeVisible();
});

test('регистрация без кода из письма сразу открывает онбординг', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Имя', { exact: true }).fill('Проверка входа');
  await page.getByLabel('Почта', { exact: true }).fill('code-test@example.invalid');
  await page.getByLabel('Пароль', { exact: true }).fill('Strong-local-test-42!');
  await page.getByLabel('Повторите пароль', { exact: true }).fill('Strong-local-test-42!');
  await page.getByText(/Принимаю/).click();
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  await page.goto('/verify-email');
  await expect(page).not.toHaveURL(/verify-email/);
});
