import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('Подбор передаёт редактируемый черновик, не публикует его автоматически', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect(page.locator('.as-thread .tg-text').first()).toBeVisible();
  await field.fill('Подбери репетитора по химии для 9 класса, ОГЭ, бюджет до 2 тыс., будни вечером');
  await field.press('Enter');
  const next = page.getByRole('link', { name: 'Проверить и оформить заявку' }).last();
  await expect(next).toBeVisible();
  // Text-only mode still has an unobstructed composer without advertising unavailable photo tools.
  if (!process.env.E2E_API_URL) {
    await expect(page.locator('.as-head').getByText('Фото недоступны.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Прикрепить фото задания'})).toHaveCount(0);
    await expect.poll(() => page.locator('.tg-main').evaluate(main => {
      const form = main.querySelector('.as-compose')?.getBoundingClientRect();
      const log = main.querySelector('.as-thread')?.getBoundingClientRect();
      return Boolean(form && log && form.top >= log.bottom + 6);
    })).toBe(true);
  }
  const demoRequests = () => page.evaluate(() => {
    const { requests, sessionUserId } = JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
    return (requests as Array<{ studentId: string; description: string }>).filter(r => r.studentId === sessionUserId);
  });
  const before = !process.env.E2E_API_URL ? (await demoRequests()).length : null;
  let published = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/requests')) published++; });
  await next.click();
  await expect(page.getByText('Проверьте черновик помощника.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Химия', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  expect(published).toBe(0);
  if (before !== null) expect(await demoRequests()).toHaveLength(before);
  await next.click();
  const description = page.getByRole('textbox', { name: 'Описание задачи' });
  await expect(description).toHaveValue(/Подготовка к ОГЭ/);
  const edited = 'Нужно разобрать задачи на химических реакциях.';
  await description.fill(edited);
  const publish = page.getByRole('button', { name: 'Опубликовать', exact: true });
  await publish.click();
  await expect(page.getByText('Заявка опубликована', { exact: true })).toBeVisible();
  if (before !== null) {
    const requests = await demoRequests();
    expect(requests).toHaveLength(before + 1);
    expect(requests.filter(r => r.description === edited)).toHaveLength(1);
  } else expect(published).toBe(1);
});
