import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Очередь отзывов: публикация не прерывает ввод замечания к соседней работе', async ({ page, baseURL }) => {
  test.skip(!!process.env.E2E_API_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  await login(page, 'admin');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const lesson = state.lessons.find((row: { id: string }) => row.id === 'l-4');
    const pending = {
      id: 'qa-reviewed', lessonId: lesson.id, tutorId: lesson.tutorId, authorName: 'Первый автор',
      authorNote: lesson.subject, rating: 5, text: 'Очень понравилось, стало проще решать уравнения.', status: 'pending', createdAt: new Date().toISOString(), revision: 1,
    };
    state.reviews.push(pending, { ...pending, id: 'qa-other', lessonId: 'qa-lesson', authorName: 'Второй автор', text: 'На занятии всё было хорошо.' });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/admin/reviews');
  const first = page.locator('.trk-card').filter({ hasText: 'Первый автор' });
  const second = page.locator('.trk-card').filter({ hasText: 'Второй автор' });
  await second.getByRole('button', { name: 'Нужна доработка' }).press('Enter');
  const note = second.getByLabel('Что нужно исправить');
  await note.fill('Уточните, что');
  const approve = first.getByRole('button', { name: 'Опубликовать' });
  await approve.focus();
  // Переключаемся на уже открытую форму до ответа на публикацию.
  await approve.evaluate((el: HTMLButtonElement) => {
    el.click();
    document.querySelector<HTMLTextAreaElement>('main textarea')?.focus();
  });
  await expect(first).toHaveCount(0);
  await expect(note).toBeFocused({ timeout: 1000 });
  await page.keyboard.insertText(' помогло на уроке.');
  await expect(note).toHaveValue('Уточните, что помогло на уроке.');
  await expect(note).toBeInViewport();
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(second).toBeVisible();
  await expect(first).toHaveCount(0);
});
