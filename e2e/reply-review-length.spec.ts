import { expect, test } from '@playwright/test';
import type { Review, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

const apiOrigin = process.env.E2E_API_URL;
const tutor: User = {
  id: 'test-tutor',
  tutorId: 'ana-test',
  role: 'tutor',
  name: 'Проверочный репетитор',
  email: 'review@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};
const review: Review = {
  id: 'r-length',
  lessonId: 'l-length',
  tutorId: 'ana-test',
  authorName: 'Проверочный ученик',
  authorNote: 'Информатика',
  rating: 5,
  text: 'Спасибо, стало понятнее!',
  createdAt: new Date().toISOString(),
  status: 'published',
  reply: null,
};

test('Ответ не обрезается в поле; короткий и предельный тексты разрешены', async ({ page }) => {
  test.skip(!apiOrigin, 'Требуется HTTP-сборка; ответы подменены, реальные данные недоступны');
  const posts: string[] = [];
  await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route) => {
    const headers = {
      'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/me') return route.fulfill({ json: tutor, headers });
    if (path === '/me/reviews') return route.fulfill({ json: [review], headers });
    if (path === '/reviews/r-length/reply') {
      const { text } = route.request().postDataJSON() as { text: string };
      posts.push(text);
      return route.fulfill({ json: { ...review, reply: text }, headers });
    }
    return route.fulfill({ json: [], headers });
  });

  await page.goto('/tutor/reviews');
  await page.getByRole('button', { name: 'Ответить', exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Ответ на отзыв' });
  const reply = page.getByRole('button', { name: 'Опубликовать ответ', exact: true });
  await expect(field).toHaveAccessibleDescription(/Изменить его после публикации нельзя/);
  await field.fill('👍');
  await expect(reply).toBeEnabled();
  await expect(page.getByText('1/1000',{exact:true})).toBeVisible();
  const limit = 'а'.repeat(999) + '👍';
  await field.fill(limit + 'Б');
  await expect(field).toHaveValue(limit + 'Б');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Ответ слишком длинный. Максимум 1000 символов.')).toBeVisible();
  await expect(reply).toBeDisabled();
  expect(posts).toHaveLength(0);
  await field.press('End');
  await field.press('Backspace');
  await expect(field).toHaveValue(limit);
  await expect(reply).toBeEnabled();
  await reply.press('Enter');
  await expect(page.locator('.trk-reply')).toContainText(limit);
  expect(posts).toEqual([limit]);
  await expectNoHorizontalScroll(page);
});
