import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('История ИИ: поиск, смена разговора, новый и датированные строки', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Создаём только изолированную историю в демо.');
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  const trigger = page.getByRole('button', { name: 'История разговоров с ИИ-помощником' });
  const buttons = page.locator('.as-history-list .as-history-select');
  const wide = page.viewportSize()!.width >= 1100;
  const panel = page.getByRole(wide ? 'complementary' : 'dialog', { name: 'История ИИ-помощника' });
  const chat = page.locator('.as-conversation');
  const heading = page.getByRole('heading', { name: 'ИИ-помощник', exact: true });
  const question = 'Как разложить квадратный трёхчлен?';
  const recent = 'Как найти скорость по графику?';
  const makeQuestion = async (value: string) => {
    await field.fill(value);
    await field.press('Enter');
    await expect(page.locator('.as-thread .tg-text')).toHaveCount(3);
  };
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  await makeQuestion(question);
  await page.getByRole('button', { name: 'Начать новый разговор' }).click();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  await makeQuestion(recent);
  await trigger.click();
  await expect(panel).toBeVisible();
  expect(await trigger.getAttribute('aria-expanded')).toBe('true');
  await expect(panel.locator('time')).toHaveCount(2);
  await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText(recent);
  if (wide) {
    const a = (await chat.boundingBox())!, b = (await panel.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  }
  const search = panel.getByRole('searchbox', { name: 'Поиск по истории' });
  await search.fill('ТРЕХЧЛЕН');
  await expect(buttons).toHaveCount(1);
  const old = panel.getByRole('button', { name: question, exact: true });
  await expect(old).toBeVisible();
  await search.fill('совпадений нет');
  await expect(panel.getByText('Ничего не найдено.')).toBeVisible();
  await panel.getByRole('button', { name: 'Сбросить поиск' }).click();
  await expect(search).toBeFocused();
  await expect(buttons).toHaveCount(2);
  await old.click();
  await expect(page.locator('.as-thread .tg-text').nth(1)).toHaveText(question);
  if (wide) {
    await expect(panel).toBeVisible();
    await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText(question);
  } else {
    await expect(panel).toHaveCount(0);
    await expect(heading).toBeFocused();
    await trigger.click();
  }
  await panel.getByRole('button', { name: 'Новый разговор', exact: true }).click();
  await expect(field).toHaveValue('');
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(1);
  if (wide) {
    await makeQuestion('Как решить уравнение с дробями?');
    await expect(panel.locator('.as-history-list li[aria-current=true]')).toContainText('Как решить уравнение с дробями?');
  } else {
    await expect(panel).toHaveCount(0);
  }
  await expectNoHorizontalScroll(page);
});
