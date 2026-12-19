import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.beforeEach(({ baseURL }) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Локальные синтетические данные');
});

test('Телефон: в списке модерации видны стоимость, документы и статус, без обрезки', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/profiles');
  const row = page.locator('.ap-queue .trk-admin-row').first();
  await expect(row).toBeVisible();
  await expect(row.locator('.trk-admin-row-price')).toBeVisible();
  await expect(row.locator('.trk-admin-row-docs')).toBeVisible();
  await expect(row.locator('.trk-admin-row-price')).toContainText('₽ / ч');
  await expect(row.locator('.trk-admin-row-docs')).toHaveText(/Документы: \d+|Без документов/);
  const clipped = await row.locator('.trk-admin-row-main > *, .st, .trk-admin-row-docs').evaluateAll(elements => elements.filter(el => el.scrollWidth > el.clientWidth + 2).length);
  expect(clipped).toBe(0);
  await expectNoHorizontalScroll(page);
  await row.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('Ученики: читаемые факты и кнопки инструментов от 44 px', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/students');
  const record = page.locator('article.mr-member-card').first();
  await expect(record.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(record.locator('dt')).toHaveText(['Следующий урок', 'Проведено уроков']);
  await expect(record.locator('dd').nth(1)).toHaveText(/^\d+$/);
  for (const name of ['Истории учеников', 'Материалы']) {
    const link = page.getByRole('navigation', { name: 'Работа с учениками' }).getByRole('link', { name });
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expectNoHorizontalScroll(page);
});

test('Уведомления: ссылка занимает стеклянную карточку, длинный текст не обрезается', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const store = JSON.parse(localStorage.getItem(key) ?? '{}');
    store.notifications.push({
      id: 'notice-g', userId: store.sessionUserId, kind: 'system', title: 'Проверка длинного текста',
      text: 'Первая строка.\n\n' + 'Идентификатор'.repeat(26), at: new Date().toISOString(), read: false, link: null,
    });
    localStorage.setItem(key, JSON.stringify(store));
  });
  await page.goto('/me/notifications');
  const notice = page.locator('article.mr-notice').filter({ has: page.getByRole('heading', { name: /Проверка длинного текста/ }) });
  await expect(notice.locator('p')).toBeVisible();
  expect(await notice.locator('p').evaluate(p => getComputedStyle(p).whiteSpace)).toBe('pre-wrap');
  const action = notice.getByRole('button', { name: 'Прочитать: Проверка длинного текста' });
  expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const link = page.locator('a.mr-note-row').first();
  await expect(link).toBeVisible();
  const linkSize = (await link.boundingBox())!;
  const cardSize = (await link.locator('..').boundingBox())!;
  expect(Math.abs(cardSize.width - linkSize.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(cardSize.height - linkSize.height)).toBeLessThanOrEqual(2);
  await expectNoHorizontalScroll(page);
  await action.press('Enter');
  await expect(action).toHaveCount(0);
});

test('История ученика: дата, абзацы и задание читаются, произвольные длинные слова не обрезаются', async ({ page }) => {
  await login(page, 'tutor');
  const sharedAt = '2026-12-19T10:00:00Z';
  await page.evaluate((date) => {
    const key = 'toprepet-mock-v5';
    const store = JSON.parse(localStorage.getItem(key) ?? '{}');
    const tutor = store.users.find((u: { id: string }) => u.id === store.sessionUserId);
    const student = store.users.find((u: { role: string }) => u.role === 'student');
    store.learning ??= { records: [], shares: [], materials: {}, ready: {} };
    store.learning.records.push({
      id: 'shared-demo', studentId: student.id, subject: 'Информатика', lessonStart: date, tutorName: tutor.name,
      covered: 'Первый абзац.\n\n' + 'ВторойАбзац'.repeat(30), difficulties: 'Работа с циклами.', nextTask: 'Задача на цикл.',
      taskStatus: 'assigned', plan: 'Внутренний черновик',
    });
    store.learning.shares.push({
      id: 'shared-demo-reference', studentId: student.id, tutorId: tutor.tutorId, createdAt: date, recordIds: ['shared-demo'],
    });
    localStorage.setItem(key, JSON.stringify(store));
  }, sharedAt);
  await page.goto('/tutor/history');
  const record = page.locator('article.mr-history-record');
  await expect(record.getByRole('heading', { level: 3 })).toContainText('Информатика');
  await expect(record.locator('time')).toHaveAttribute('datetime', sharedAt);
  await expect(record.locator('dt')).toHaveText(['Разобрали', 'Трудности', 'Задание']);
  await expect(record.locator('dd').first()).toHaveCSS('white-space', 'pre-wrap');
  await expect(record).toContainText('Задание выдано');
  await expect(record).not.toContainText('Внутренний черновик');
  await expectNoHorizontalScroll(page);
});
