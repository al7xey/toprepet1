import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const width of [1024, 1440]) {
  test(`Отзывы администратора ${width}px: «Назад» слева, решение справа`, async ({ page, baseURL }, testInfo) => {
    test.skip(Boolean(process.env.E2E_API_URL) || Boolean(testInfo.project.use.isMobile) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только локальная десктопная демоверсия');
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'admin');
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      const lesson = state.lessons.find((row: { id: string }) => row.id === 'l-4');
      state.reviews.unshift({
        id: 'qa-return-position', lessonId: lesson.id, tutorId: lesson.tutorId, authorName: 'Тестовый автор',
        authorNote: lesson.subject, rating: 5, text: 'Полезный разбор темы.', status: 'pending', createdAt: new Date().toISOString(), revision: 1,
      });
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.goto('/admin/reviews');
    const card = page.getByRole('article').filter({ hasText: 'Тестовый автор' });
    const start = card.getByRole('button', { name: 'Нужна доработка', exact: true });
    await start.press('Enter');
    const note = card.getByLabel('Что нужно исправить');
    await expect(note).toBeFocused();
    await note.fill('Добавьте короткий пример.');
    const back = card.getByRole('button', { name: 'Назад', exact: true });
    const action = card.getByRole('button', { name: 'Вернуть на доработку', exact: true });
    const row = back.locator('..');
    const before = await Promise.all([back.boundingBox(), action.boundingBox(), row.boundingBox()]);
    if (process.env.TOPREPET_UI_PROOF) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${process.env.TOPREPET_UI_PROOF}-admin-review-${width}.png`, animations: 'disabled' });
    }
    await back.press('Enter');
    await expect(start).toBeFocused();
    await expect(note).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    const [left, right, rail] = before;
    expect(Math.abs(left!.x - rail!.x)).toBeLessThan(3);
    expect(Math.abs(right!.x + right!.width - rail!.x - rail!.width)).toBeLessThan(3);
  });
}

test('Документ администратора: «Назад» на левом краю и ничего не отправляет', async ({ page, baseURL }, testInfo) => {
  test.skip(Boolean(process.env.E2E_API_URL) || Boolean(testInfo.project.use.isMobile) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только локальная десктопная демоверсия');
  await login(page, 'admin');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const docs = Object.values(state.documents).flat() as { status: string; title: string; downloadUrl?: string }[];
    const doc = docs.find(item => item.status === 'checking')!;
    doc.title = 'Синтетический сертификат';
    doc.downloadUrl = '/images/test-document';
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/admin/documents');
  const card = page.locator('.trk-card').filter({ hasText: 'Синтетический сертификат' });
  const start = card.getByRole('button', { name: 'Отклонить документ', exact: true });
  await start.press('Enter');
  const reason = card.getByRole('combobox', { name: 'Причина отклонения' });
  await expect(reason).toBeFocused();
  const back = card.getByRole('button', { name: 'Назад', exact: true });
  const action = card.getByRole('button', { name: 'Отклонить и сообщить', exact: true });
  await expect(action).toBeDisabled();
  const [left, right, rail] = await Promise.all([back.boundingBox(), action.boundingBox(), back.locator('..').boundingBox()]);
  if (process.env.TOPREPET_UI_PROOF) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${process.env.TOPREPET_UI_PROOF}-admin-document.png`, animations: 'disabled' });
  }
  await back.press('Enter');
  await expect(start).toBeFocused();
  await expect(reason).toHaveCount(0);
  expect(Math.abs(left!.x - rail!.x)).toBeLessThan(3);
  expect(Math.abs(right!.x + right!.width - rail!.x - rail!.width)).toBeLessThan(3);
  await expectNoHorizontalScroll(page);
});
