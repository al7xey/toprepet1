import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

// Each case gets fresh local demo storage; never submit decisions to an external API.
const sizes = [[320, 568], [390, 844], [768, 1024], [1024, 768], [1440, 900]] as const;

async function checkLayout(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expectNoHorizontalScroll(page);
  const clipped = await page.locator('main button:visible, [role=dialog] button:visible, main .cap:visible').evaluateAll(nodes =>
    nodes.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.textContent?.slice(0, 60)));
  expect(clipped, 'текст и кнопки не должны обрезаться').toEqual([]);
}

for (const [width, height] of sizes) test.describe('Администратор ' + width, () => {
  test.use({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600 });
  test.beforeEach(async ({ baseURL }, info) => {
    test.skip(info.project.name !== 'desktop' || !!process.env.E2E_API_URL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL ?? ''), 'Локальная демоверсия, своя сетка экранов');
  });

  test('TRD-284–287: жалоба, назначение, решение и возврат из поиска', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/chats/c-1');
    await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
    const reason = 'Проверка очереди жалоб по номеру';
    await page.getByLabel('Причина жалобы').fill(reason);
    await page.getByRole('button', { name: 'Отправить жалобу' }).click();
    const receipt = page.getByRole('dialog', { name: 'Жалоба отправлена' });
    const caseNumber = receipt.locator('.p-report-receipt > b');
    await expect(caseNumber).toBeVisible();
    await expect(caseNumber).not.toHaveText('');
    const id = await caseNumber.innerText();
    await logout(page);
    await login(page, 'admin');
    await page.goto('/admin/disputes');
    await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
    await expect(page.getByText('Новая', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Взять в работу' }).click();
    await expect(page.getByText('В работе', { exact: true })).toBeVisible();
    await checkLayout(page);
    await page.getByRole('button', { name: 'Не подтвердить' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }).click();
    await expect(page.getByText('Жалоб в этом списке пока нет')).toBeVisible();
    const resolved = page.getByRole('tab', { name: 'Рассмотренные' });
    await resolved.click();
    await page.reload();
    await expect(page.getByText('Нарушение не подтверждено', { exact: false })).toBeVisible();
    const search = page.getByLabel('Номер обращения');
    await search.fill(id);
    await page.getByRole('button', { name: 'Найти' }).click();
    await expect(page.getByText(reason)).toBeVisible();
    await page.getByRole('button', { name: 'Сбросить поиск' }).click();
    await expect(resolved).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(search).toHaveValue(id);
    await search.fill('unknown');
    await page.getByRole('button', { name: 'Найти' }).click();
    await expect(page.getByText('Жалоба с таким номером не найдена')).toBeVisible();
    await checkLayout(page);
  });

  test('TRD-281–282: кому оставили отзыв, отмена возврата и публикация', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/lessons/l-4/review');
    await page.locator('.trk-rating-star').nth(4).click();
    const text = 'Понятно объяснили тему, особенно помог пример с графиком.';
    await page.locator('textarea').fill(text);
    await page.getByRole('button', { name: 'Отправить отзыв' }).click();
    await expect(page.getByText('Спасибо за отзыв')).toBeVisible({ timeout: 15_000 });
    await logout(page);
    await login(page, 'admin');
    await page.goto('/admin/reviews');
    const card = page.locator('.trk-card').filter({ hasText: text });
    await expect(card).toContainText(/Репетитор:.*Екатерина/);
    const revise = card.getByRole('button', { name: 'Нужна доработка' });
    await revise.press('Enter');
    const note = card.getByLabel('Что нужно исправить');
    await expect(note).toBeFocused();
    await expect(note).toBeInViewport({ ratio: 1 });
    await note.fill('   ');
    await expect(card.getByRole('button', { name: 'Вернуть на доработку' })).toBeDisabled();
    await checkLayout(page);
    const rejected = 'Уточните у нас: qa@example.invalid';
    await note.fill(rejected);
    await card.getByRole('button', { name: 'Вернуть на доработку' }).press('Enter');
    await expect(note).toHaveAccessibleDescription('Не указывайте контакты в причине');
    await expect(note).toBeFocused();
    await expect(note).toHaveValue(rejected);
    await note.fill('Поясните, что именно было полезно.');
    await expect(card.getByRole('alert')).toHaveCount(0);
    await card.getByRole('button', { name: 'Назад' }).press('Enter');
    await expect(revise).toBeFocused();
    await card.getByRole('button', { name: 'Опубликовать' }).click();
    await expect(page.getByText('Очередь пуста')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Отзывы на проверке' })).toBeFocused();
    await page.reload();
    await expect(page.getByText('Очередь пуста')).toBeVisible({ timeout: 15_000 });
    await page.goto('/teachers/ekaterina-morozova');
    await expect(page.getByText(text)).toBeVisible();
  });

  test('TRD-283, 448: после возврата фокус у следующего автора, ученик видит причину и прежний текст', async ({ page }) => {
    await login(page, 'admin');
    const original = 'Мне всё понравилось, я понял новую тему.';
    await page.evaluate((text) => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      const lesson = state.lessons.find((row: { id: string }) => row.id === 'l-4');
      lesson.reviewId = 'qa-revise';
      const pending = {
        id: lesson.reviewId, lessonId: lesson.id, tutorId: lesson.tutorId, authorName: lesson.studentName,
        authorNote: lesson.subject, rating: 5, text, status: 'pending', createdAt: new Date().toISOString(), revision: 1,
      };
      state.reviews.push(pending, { ...pending, id: 'qa-next', lessonId: 'qa-other', authorName: 'Второй автор', text: 'Другой отзыв' });
      localStorage.setItem(key, JSON.stringify(state));
    }, original);
    await page.goto('/admin/reviews');
    const first = page.locator('.trk-card').filter({ hasText: original });
    await first.getByRole('button', { name: 'Нужна доработка' }).click();
    const reason = 'Уточните, какую тему вы разбирали на занятии.';
    await first.getByLabel('Что нужно исправить').fill(reason);
    await first.getByRole('button', { name: 'Вернуть на доработку' }).press('Enter');
    await expect(page.getByText('Второй автор', { exact: true })).toBeFocused();
    await page.reload();
    await expect(page.getByText('Другой отзыв')).toBeVisible();
    await expect(first).toHaveCount(0);
    await logout(page);
    await login(page, 'student');
    await page.goto('/me/lessons/l-4/review');
    await expect(page.getByText(reason, { exact: false })).toBeVisible();
    await expect(page.getByLabel('Ваш отзыв')).toHaveValue(original);
    await checkLayout(page);
  });

  test('TRD-288–289: обе стороны спора, отмена и итог после перезагрузки', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/lessons/l-7');
    await page.getByRole('link', { name: 'Сообщить о проблеме' }).click();
    await page.getByRole('button', { name: 'Репетитор не пришёл' }).click();
    const message = 'Ждали двадцать минут, репетитор не вышел на связь.';
    await page.locator('textarea').fill(message);
    await page.getByRole('button', { name: 'Отправить обращение' }).click();
    await expect(page).toHaveURL(/\/me\/disputes\//);
    const id = page.url().split('/disputes/')[1];
    await logout(page);
    await login(page, 'tutor');
    await page.goto('/tutor/disputes/' + id);
    const reply = 'Я ждала в назначенное время, но ученик не подключился.';
    await page.locator('textarea').fill(reply);
    await page.getByRole('button', { name: 'Отправить ответ' }).click();
    await expect(page.getByText(/Ответ отправлен/).first()).toBeVisible();
    await logout(page);
    await login(page, 'admin');
    await page.goto('/admin/disputes');
    const card = page.locator('.trk-card').filter({ hasText: message });
    await expect(card).toContainText('Обращение ученика');
    await expect(card).toContainText('Ответ репетитора');
    await expect(card).toContainText(reply);
    await checkLayout(page);
    const tutorDecision = card.getByRole('button', { name: 'Решить в пользу репетитора' });
    await tutorDecision.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Закрыть' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Подтвердить' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Закрыть' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(tutorDecision).toBeFocused();
    await card.getByRole('button', { name: 'Решить в пользу ученика' }).click();
    await expect(page.getByRole('dialog')).toContainText('TopRepet не переводит деньги');
    await checkLayout(page);
    await page.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(page.getByText('Открытых споров нет')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Открытые/ })).toBeFocused();
    const resolved = page.getByRole('tab', { name: 'Решённые' });
    await resolved.click();
    await expect(card).toContainText('В пользу ученика');
    await page.reload();
    await expect(resolved).toHaveAttribute('aria-selected', 'true');
    await expect(card).toContainText('В пользу ученика');
    await expect(resolved).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole('button', { name: /Решить в пользу/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
    await page.locator('header').getByRole('link', { name: 'Споры', exact: true }).click();
    await expect(resolved).toHaveAttribute('aria-selected', 'true');
    await expect(card).toContainText('В пользу ученика');
    await expect(resolved).toBeInViewport({ ratio: 1 });
  });

  test('TRD-277–280: отмена скрытия анкеты, очередь документов и причины отказа', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/profiles');
    const search = page.getByLabel('Поиск анкеты');
    await search.fill('ekaterina@toprepet.ru');
    expect((await search.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.trk-admin-row')).toHaveCount(1);
    const count = page.locator('.trk-admin-row-docs');
    await expect(count).toBeVisible();
    await expect(count).toHaveText('Документы: 2');
    await checkLayout(page);
    await page.locator('.trk-admin-row').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Скрыть', exact: true }).click();
    const comment = dialog.getByLabel('Комментарий для репетитора');
    await comment.fill('Отменённое решение');
    await dialog.getByRole('button', { name: 'Назад' }).click();
    await expect(dialog.getByRole('button', { name: 'Оставить в каталоге' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Скрыть', exact: true }).click();
    await expect(comment).toHaveValue('');
    await checkLayout(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      const doc = { id: 'qa-doc-1', title: 'Диплом', status: 'checking' };
      state.documents['ekaterina-morozova'] = [doc, { ...doc, id: 'qa-doc-2', title: 'Справка', downloadUrl: '/qa-test.pdf' }];
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.goto('/admin/documents?cursor=zzzz');
    await expect(page.getByText('На этой странице документов нет')).toBeVisible();
    await page.getByRole('button', { name: 'К началу очереди' }).click();
    const missing = page.locator('.trk-card').filter({ hasText: 'Файл не приложен' });
    await expect(missing).toContainText('Диплом');
    await expect(missing.getByRole('button')).toHaveCount(0);
    const ready = page.locator('.trk-card').filter({ hasText: 'Справка' });
    const reject = ready.getByRole('button', { name: 'Отклонить документ' });
    const reason = ready.getByLabel('Причина отклонения');
    await reject.press('Enter');
    await expect(reason).toBeFocused();
    await expect(reason).toBeInViewport({ ratio: 1 });
    await reason.selectOption('other');
    await ready.getByLabel('Что нужно исправить').fill('Отменённое решение');
    await ready.getByRole('button', { name: 'Назад' }).press('Enter');
    await expect(reject).toBeFocused();
    await reject.press('Enter');
    await expect(reason).toHaveValue('');
    await expect(ready.getByLabel('Комментарий (необязательно)')).toHaveValue('');
    await reason.selectOption('other');
    await ready.getByLabel('Что нужно исправить').fill('   ');
    await expect(ready.getByRole('button', { name: 'Отклонить и сообщить' })).toBeDisabled();
    await ready.getByLabel('Причина отклонения').selectOption('unreadable');
    await expect(ready.getByLabel('Комментарий (необязательно)')).toBeVisible();
    await checkLayout(page);
    await ready.getByRole('button', { name: 'Отклонить и сообщить' }).click();
    const rejected = ready.locator('[data-document-status]');
    await expect(rejected).toHaveText('Отклонён');
    await expect(rejected).toBeFocused();
    await expect(rejected).toBeInViewport({ ratio: 1 });
    await page.reload();
    await expect(missing).toContainText('Диплом');
    await expect(ready).toHaveCount(0);
  });
});
