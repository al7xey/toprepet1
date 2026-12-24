import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('Запись: с нижней кнопки видны ошибки времени и согласия, запись не создаётся', async ({
  page,
  baseURL,
}) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(
    !local.test(baseURL ?? '') || (!!api && !local.test(api)),
    'Только локальный стенд',
  );
  await login(page, 'student');
  await page.goto('/book/ekaterina-morozova?kind=regular');
  const picker = page.getByRole('region', { name: 'Когда' });
  const firstSlot = picker.locator('button.slot').first();
  const submit = page.getByRole('button', { name: 'Записаться', exact: true });
  const consent = page.getByRole('checkbox', { name: /Согласен/ });
  await expect(firstSlot).toBeVisible();
  await expect(submit).toBeEnabled();
  expect((await submit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalScroll(page);

  const bookingWrites: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/bookings'
    )
      bookingWrites.push(request.url());
  });

  await submit.press('Enter');
  const timeError = picker.getByText('Выберите время', { exact: true });
  await expect(timeError).toBeFocused();
  await expect(timeError).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  const currentDay = picker.getByRole('tab', { selected: true });
  await expect(currentDay).toBeFocused();
  await expect(currentDay).toHaveAccessibleDescription('Выберите время');
  await page.keyboard.press('Tab');
  await expect(firstSlot).toBeFocused();

  await firstSlot.press('Enter');
  await expect(timeError).toHaveCount(0);
  await submit.press('Enter');
  await expect(consent).toBeFocused();
  const transferRule = 'До согласия второй стороны время урока не меняется.';
  await expect(consent).toHaveAccessibleDescription(transferRule + ' Подтвердите согласие');
  await expect(consent).toHaveAttribute('aria-invalid', 'true');
  await expect(
    page.getByText('Подтвердите согласие', { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page).toHaveURL(/\/book\/ekaterina-morozova\?kind=regular$/);
  expect(bookingWrites).toEqual([]);

  await page.keyboard.press('Space');
  await expect(consent).toBeChecked();
  await expect(consent).toHaveAccessibleDescription(transferRule);
  await submit.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена' }),
  ).toBeVisible();
  const confirmationUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(confirmationUrl);
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена' }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  if (api) expect(bookingWrites).toHaveLength(1);
});
