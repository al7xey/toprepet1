import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('один ответ на отзыв: ошибка, восстановление после потери подтверждения и публикация', async ({
  page,
}) => {
  test.skip(
    Boolean(process.env.E2E_API_URL) && !process.env.E2E_REVIEW_FIXTURES,
    'Нужны одноразовые отзывы из check-review-reply.sh',
  );
  const width = page.viewportSize()!.width;
  const text = `С преподавателем разобрались в грамматике. Пример ${width}.`;
  const answer =
    'Спасибо за отзыв! Рада, что с грамматикой теперь всё понятно.';
  await login(page, 'tutor');
  if (!process.env.E2E_API_URL) {
    await page.evaluate((sample) => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      const review = state.reviews.find(
        (r: { tutorId: string }) => r.tutorId === 'ekaterina-morozova',
      );
      Object.assign(review, { text: sample, reply: null });
      localStorage.setItem(key, JSON.stringify(state));
    }, text);
  }
  await page.goto('/tutor/reviews');
  const card = page.locator('.trk-card').filter({ hasText: text });
  const reply = card.getByRole('button', { name: 'Ответить' });
  const publish = card.getByRole('button', { name: 'Опубликовать ответ', exact: true });
  const field = card.getByLabel('Ответ на отзыв');
  const cancel = card.getByRole('button', { name: 'Отмена' });
  await reply.press('Enter');
  await expect(field).toBeFocused();
  await cancel.press('Enter');
  await expect(reply).toBeFocused();
  await reply.press('Enter');
  await field.fill('Пишите на sample@example.org');
  await publish.press('Enter');
  await expect(card.getByText(/запрещены/)).toBeVisible();
  await expect(field).toHaveValue('Пишите на sample@example.org');
  await expect(field).toBeFocused();
  await field.fill(answer);
  let attempts = 0;
  let release!: () => void;
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  if (process.env.E2E_API_URL) {
    await page.route('**/reviews/*/reply', async (route) => {
      attempts += 1;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await pause;
      await route.abort('failed');
    });
  }
  await publish.press('Enter');
  if (process.env.E2E_API_URL) {
    try {
      await expect(publish).toBeDisabled();
      await expect(cancel).toBeDisabled();
      await expect(field).not.toBeEditable();
    } finally {
      release();
    }
  }
  const saved = card.locator('.trk-reply');
  await expect(saved).toContainText(answer);
  if (process.env.E2E_API_URL) expect(attempts).toBe(1);
  await expect(saved).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(saved).toContainText(answer);
  await expect(reply).toHaveCount(0);
  if (process.env.E2E_API_URL) await page.context().clearCookies();
  else await logout(page);
  for (const role of ['guest', 'student']) {
    if (role === 'student') await login(page, 'student');
    await page.goto('/teachers/ekaterina-morozova');
    const published = page
      .locator('.pf-reviews article')
      .filter({ hasText: text });
    await expect(published.getByText('Ответ репетитора', { exact: true })).toBeVisible();
    await expect(published.getByText(answer, { exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});
