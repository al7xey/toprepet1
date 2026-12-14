import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Споры: после решения внизу списка видны вкладка и оставшееся обращение', async ({ page, baseURL }) => {
  test.skip(!!process.env.E2E_API_URL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  await login(page, 'admin');
  await expect(page.getByText('Открытых споров нет')).toBeVisible();
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    for (const [lessonId, text, tutorReply] of [
      ['l-4', 'Прошлый урок закончился слишком рано.', null],
      ['l-7', 'Урок сегодня не состоялся.', 'Я был на занятии до конца.'],
    ]) {
      const lesson = state.lessons.find((item: { id: string }) => item.id === lessonId);
      lesson.status = 'disputed';
      lesson.disputeId = 'd-' + lessonId;
      state.disputes.push({
        id: lesson.disputeId, lessonId, text, reason: 'Вопрос по занятию', tutorReply,
        status: tutorReply ? 'tutor_replied' : 'open', resolution: null, createdAt: new Date().toISOString(),
      });
    }
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  const open = page.getByRole('tab', { name: /Открытые/ });
  const first = page.locator('.trk-card').filter({ hasText: 'Прошлый урок' });
  const second = page.locator('.trk-card').filter({ hasText: 'Урок сегодня' });
  await expect(open).toContainText('2');
  await expect(second).toContainText('Ответ репетитора');
  const decide = second.getByRole('button', { name: 'Решить в пользу репетитора' });
  await decide.scrollIntoViewIfNeeded();
  await decide.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Подтвердить' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(open).toHaveText(/Открытые\s*1/);
  await expect(open).toBeInViewport({ ratio: 1 });
  await expect(first.getByRole('heading')).toBeInViewport();
  await expect(second).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await open.press('ArrowRight');
  await expect(second).toContainText('Решение в пользу репетитора');
  await page.reload();
  await expect(second).toContainText('Решение в пользу репетитора');
  await expect(first).toHaveCount(0);
});
