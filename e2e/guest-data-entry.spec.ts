import { expect, test } from '@playwright/test';

test('Сведения о данных доступны в пустой истории даже без localStorage', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Локальная демонстрация, без внешнего ИИ');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Недоступно', 'SecurityError'); } });
  });
  await page.goto('/assistant/');
  await page.getByRole('textbox', { name: 'Сообщение помощнику' }).waitFor();
  await expect(page.getByRole('button', { name: 'Конфиденциальность' })).toBeHidden();
  await page.getByRole('button', { name: 'История', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'История гостевых чатов' });
  await expect(panel).toContainText('Здесь появятся ваши чаты.');
  const privacy = panel.getByRole('button', { name: 'Конфиденциальность' });
  await expect(privacy).toHaveClass(/\bbtn-line\b/);
  await expect(privacy).toHaveCSS('text-decoration-line', 'none');
  await privacy.click();
  const dialog = page.getByRole('dialog', { name: 'Конфиденциальность чата' });
  await expect(dialog).toContainText('История доступна только до закрытия страницы.');
  await expect(dialog).toContainText('Сообщения не отправляются внешнему сервису.');
  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await panel.getByRole('button', { name: 'К чату' }).click();
  await expect(page.getByRole('textbox', { name: 'Сообщение помощнику' })).toBeEditable();
});
