import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('гостевая заявка: шкала шагов, сгруппированные поля и один левый край', async ({ page }) => {
  await page.goto('/me/requests/new');
  const wizard = page.locator('.p-request-wizard');
  const heading = page.getByRole('heading', { level: 1 });
  const steps = wizard.getByRole('list', { name: 'Шаги заявки' });
  const active = steps.locator('[aria-current=step]');
  const back = wizard.getByRole('link', { name: 'На главную' });
  await expect(back).toHaveAttribute('href', '/');
  await expect(active).toHaveText('1Предмет и цель');
  const initialX = (await heading.boundingBox())!.x;
  await expect(page.getByRole('button', { name: 'Все', exact: true })).toBeVisible();
  for (const name of ['Математика', '5–9 класс', 'Домашние задания']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await expect(active).toHaveText('2Время и бюджет');
  await expect(heading).toBeFocused();
  expect((await heading.boundingBox())!.x).toBeCloseTo(initialX);
  const cards = wizard.locator('.p-request-step .trk-card');
  const first = (await cards.nth(0).boundingBox())!;
  const second = (await cards.nth(1).boundingBox())!;
  if ((await wizard.boundingBox())!.width >= 720) expect(first.y).toBeCloseTo(second.y);
  else expect(second.y).toBeGreaterThan(first.y + first.height);
  const hint = wizard.getByText('Правый край шкалы:', { exact: false });
  await expect(hint).toBeVisible();
  await page.getByRole('spinbutton', { name: 'До, ₽', exact: true }).fill('2500');
  await expect(hint).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('заявка ученика: цена за урок, читаемые времена и принятие без брони', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Используются две отклика из демо');
  await login(page, 'student');
  await page.goto('/me/requests/r-1');
  const layout = page.locator('.p-request-detail');
  const replies = page.getByRole('region', { name: 'Отклики' });
  const context = page.getByRole('region', { name: 'Ваша заявка' });
  const accept = page.getByRole('button', { name: 'Принять и написать' }).first();
  const first = replies.getByRole('article').first();
  const time = first.locator('.p-response-time').first();
  await expect(accept).toBeVisible();
  await expect(first.getByText('за урок', { exact: true })).toBeVisible();
  await expect(time).toBeVisible();
  await expect(first.locator('.p-response-slots a')).toHaveCount(0);
  const actions = first.locator('.p-response-actions');
  const actionWidth = (await actions.boundingBox())!.width;
  if (actionWidth >= 265) {
    const profile = first.getByRole('link', { name: 'Анкета', exact: true });
    expect((await accept.boundingBox())!.y).toBeCloseTo((await profile.boundingBox())!.y);
  }
  const a = (await replies.boundingBox())!, b = (await context.boundingBox())!;
  if ((await layout.boundingBox())!.width >= 770) expect(b.x).toBeGreaterThan(a.x + a.width);
  else expect(b.y).toBeGreaterThan(a.y + a.height);
  const when = (await time.textContent())!;
  await expectNoHorizontalScroll(page);
  await accept.click();
  await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toBeVisible();
  await page.goto('/me/requests/r-1');
  await expect(first.getByText('Отклик принят', { exact: true })).toBeVisible();
  await expect(first.getByRole('link', { name: when, exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('ошибка принятия видна перед действиями, а недоступная заявка даёт путь назад', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Меняется только локальный демо-ответ');
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    state.responses[0].tutorId = 'nonexistent-preview-tutor';
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/me/requests/r-1');
  const first = page.getByRole('article').first();
  const accept = first.getByRole('button', { name: 'Принять и написать' });
  await accept.press('Enter');
  const error = first.locator('.p-response-error');
  await expect(error.getByRole('alert')).toBeInViewport();
  await expect(error).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(accept).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.goto('/me/requests/nonexistent-preview-request');
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('Заявка недоступна');
  await expect(notice.getByRole('link', { name: 'К моим заявкам' })).toHaveAttribute('href', '/me/requests');
  await expectNoHorizontalScroll(page);
});
