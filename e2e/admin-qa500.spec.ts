import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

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
    const id = await receipt.locator('p b').innerText();
    await logout(page);
    await login(page, 'admin');
    await page.goto('/admin/disputes');
    await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
    await expect(page.getByText('Новая', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Взять в работу' }).click();
    await expect(page.getByText('В работе', { exact: true })).toBeVisible();
    await checkLayout(page);
    await page.getByRole('button', { name: 'Не подтвердить' }).click();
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
    await card.getByRole('button', { name: 'Нужна доработка' }).click();
    await card.getByLabel('Что нужно исправить').fill('   ');
    await expect(card.getByRole('button', { name: 'Вернуть на доработку' })).toBeDisabled();
    await checkLayout(page);
    await card.getByRole('button', { name: 'Назад' }).click();
    await card.getByRole('button', { name: 'Опубликовать' }).click();
    await expect(page.getByText('Очередь пуста')).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(page.getByText('Очередь пуста')).toBeVisible({ timeout: 15_000 });
    await page.goto('/teachers/ekaterina-morozova');
    await expect(page.getByText(text)).toBeVisible();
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
    await card.getByRole('button', { name: 'Решить в пользу репетитора' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await card.getByRole('button', { name: 'Решить в пользу ученика' }).click();
    await expect(page.getByRole('dialog')).toContainText('TopRepet не переводит деньги');
    await checkLayout(page);
    await page.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(page.getByText('Открытых споров нет')).toBeVisible();
    await page.reload();
    await page.getByRole('tab', { name: 'Решённые' }).click();
    await expect(card).toContainText('В пользу ученика');
    await expect(card.getByRole('button', { name: /Решить в пользу/ })).toHaveCount(0);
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
    await expect(count).toHaveText('2 док.');
    await checkLayout(page);
    await page.locator('.trk-admin-row').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Скрыть', exact: true }).click();
    const comment = dialog.getByLabel('Комментарий для репетитора');
    await comment.fill('Отменённое решение');
    await dialog.getByRole('button', { name: 'Назад' }).click();
    await expect(dialog.getByRole('button', { name: 'Оставить в каталоге' })).toBeVisible();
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
    await ready.getByRole('button', { name: 'Отклонить документ' }).click();
    await ready.getByLabel('Причина отклонения').selectOption('other');
    await ready.getByLabel('Что нужно исправить').fill('   ');
    await expect(ready.getByRole('button', { name: 'Отклонить и сообщить' })).toBeDisabled();
    await ready.getByLabel('Причина отклонения').selectOption('unreadable');
    await expect(ready.getByLabel('Комментарий (необязательно)')).toBeVisible();
    await checkLayout(page);
    await ready.getByRole('button', { name: 'Отклонить и сообщить' }).click();
    await expect(ready.getByText('Отклонён', { exact: true })).toBeVisible();
    await page.reload();
    await expect(missing).toContainText('Диплом');
    await expect(ready).toHaveCount(0);
  });
});
