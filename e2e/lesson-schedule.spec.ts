import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('выходной показывает конфликт до сохранения и оставляет запись действующей', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  await page.getByRole('button', { name: /^16 января/ }).click();
  await page.getByRole('button', { name: 'Выходной', exact: true }).click();
  await expect(page.getByText('Записи вне новых рабочих часов')).toBeVisible();
  const link = page.getByRole('link', { name: /16 января,.*Ольга/ });
  await expect(link).toHaveAttribute('href', '/tutor/lessons/l-1');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('button', { name: '16 января, выходной', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', {name:'Даты',exact:true}).click();
  await page.getByRole('button',{name:'16 января, выходной',exact:true}).click();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByText('Подтверждён', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Открыть переписку', exact: true })).toHaveAttribute('href', '/tutor/chats/c-1');
  await expect(page.getByRole('link', { name: 'Войти в урок' })).toHaveCount(0);
});

test('ученик подтверждает пересечение при принятии переноса', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key) ?? '{}');
    const original = state.lessons.find((lesson: { id: string }) => lesson.id === 'l-1');
    const overlapping = state.lessons.find((lesson: { id: string }) => lesson.id === 'l-3');
    // Known free Monday slot with the original tutor; another tutor already has a partially overlapping lesson.
    original.moveProposal = { start: new Date('2029-01-15T18:00:00+03:00').toISOString(), by: 'tutor' };
    overlapping.start = new Date('2029-01-15T18:30:00+03:00').toISOString();
    overlapping.status = 'confirmed';
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/me/lessons/l-1');
  const accept = page.getByRole('button', { name: 'Принять', exact: true });
  await expect(page.getByText('У вас уже есть запись на это время.', { exact: false })).toBeVisible();
  await expect(accept).toBeDisabled();
  await page.getByText('Подтверждаю совпадающее время', { exact: true }).click();
  await accept.click();
  await expect(page.getByText('Перенос подтверждён', { exact: true })).toBeVisible();
});

test.describe('календарь в часовом поясе расписания', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });

  test('когда по Москве ещё декабрь, локальный январь не скрывает сегодняшний день', async ({ page }) => {
    // At this instant Kiritimati is already in 2029; the tutor's schedule isn't.
    await page.clock.setFixedTime(new Date('2028-12-31T12:00:00Z'));
    await login(page, 'tutor');
    await page.goto('/tutor/schedule');
    await page.getByRole('tab', { name: 'Даты', exact: true }).click();
    const month = page.locator('.trk-month-title');
    await expect(month).toHaveText('Декабрь 2028');
    const today = page.getByRole('button', { name: /^31 декабря/ });
    await expect(today).toHaveClass(/\btoday\b/);
    await expect(today).toBeEnabled();
    await expect(page.getByRole('button', { name: /^30 декабря/ })).toBeDisabled();
    await today.click();
    await expect(page.getByRole('heading', { name: 'Воскресенье, 31 декабря' })).toBeVisible();
    await page.getByRole('button', { name: 'Выходной', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByRole('button', { name: '31 декабря, выходной', exact: true })).toBeVisible();

    const previous = page.getByRole('button', { name: 'Предыдущий месяц' });
    await expect(previous).toBeDisabled();
    await page.getByRole('button', { name: 'Следующий месяц' }).click();
    await expect(month).toHaveText('Январь 2029');
    await previous.click();
    await expect(month).toHaveText('Декабрь 2028');
  });
});

for (const role of ['student', 'tutor'] as const) {
  test(`перенос (${role}): после смены дня нужно заново выбрать время`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    await login(page, role);
    await page.goto(role === 'student' ? '/me/lessons/l-1' : '/tutor/lessons/l-1');
    const open = page.getByRole('button', { name: role === 'student' ? 'Перенести' : 'Предложить перенос', exact: true });
    await open.click();
    const modal = page.getByRole('dialog');
    const days = modal.getByRole('tab');
    const propose = modal.getByRole('button', { name: 'Предложить это время' });
    const first = modal.locator('.slot').first();
    await first.click();
    await expect(propose).toBeEnabled();
    await days.nth(1).click();
    await expect(days.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(modal.getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(propose).toBeDisabled();
    await days.first().click();
    await expect(propose).toBeDisabled();
    await first.click();
    await expect(propose).toBeEnabled();
    await propose.click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByText(role === 'student' ? 'Предложение отправлено репетитору' : 'Предложение отправлено ученику', { exact: true })).toBeVisible();
  });
}
