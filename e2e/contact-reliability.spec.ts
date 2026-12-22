import { expect, test } from '@playwright/test';
import { login, logout } from './helpers';

test('при медленной отправке новый черновик остаётся в поле и неизвестное присутствие скрыто', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    Object.defineProperty(window, 'setTimeout', { value: (handler: TimerHandler, delay?: number, ...args: unknown[]) => original(handler, delay === 150 ? 1600 : delay, ...args) });
  });
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const box = page.getByLabel('Сообщение', { exact: true });
  const button = page.getByRole('button', { name: 'Отправить', exact: true });
  await box.fill('Первое сообщение для проверки');
  await button.click();
  await expect(button).toBeDisabled();
  await box.fill('Второй черновик во время отправки');
  await expect(page.locator('.tg-thread').getByText('Первое сообщение для проверки', { exact: true })).toBeVisible();
  await expect(box).toHaveValue('Второй черновик во время отправки');
  await expect(page.locator('.tg-peer').getByText('не в сети', { exact: true })).toHaveCount(0);
  await button.click();
  await expect(page.locator('.tg-thread').getByText('Второй черновик во время отправки', { exact: true })).toHaveCount(1);
  await expect(box).toHaveValue('');
});

test('ответ вне экрана и неактивная вкладка не отмечаются просмотром', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'hasFocus', { value: () => sessionStorage.getItem('tr-chat-active') === 'yes' });
  });
  await login(page, 'student');
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
    for (let n = 0; n < 36; n++) state.messages.push({
      id: 'check-visibility-' + n, conversationId: 'c-1', authorId: 'u-tutor',
      kind: 'text', text: 'Контрольное сообщение ' + n, read: false,
      at: new Date(Date.now() - (36 - n) * 1000).toISOString(),
    });
    localStorage.setItem('toprepet-mock-v5', JSON.stringify(state));
  });
  await page.goto('/me/chats/c-1');
  const last = page.getByText('Контрольное сообщение 35', { exact: true });
  const persistedRead = (n: number) => page.evaluate((id) => {
    const state = JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
    return state.messages.find((m: { id: string }) => m.id === id).read;
  }, 'check-visibility-' + n);
  await expect(last).toBeInViewport();
  expect(await persistedRead(35)).toBe(false);
  await page.locator('.tg-thread').evaluate((node) => { node.scrollTop = 0; });
  await expect(last).not.toBeInViewport();
  await page.evaluate(() => {
    sessionStorage.setItem('tr-chat-active', 'yes');
    window.dispatchEvent(new Event('focus'));
  });
  await expect.poll(() => persistedRead(0)).toBe(true);
  expect(await persistedRead(35)).toBe(false);
  await page.locator('.tg-thread').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await expect.poll(() => persistedRead(35)).toBe(true);
});

test('две стороны подают жалобу, модератор находит её по номеру и сохраняет решение', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  await page.getByLabel('Причина жалобы').fill('Контрольная жалоба ученика');
  await page.getByText('Также заблокировать отправку сообщений', { exact: false }).click();
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  const receipt = page.getByRole('dialog', { name: 'Жалоба отправлена' });
  await expect(receipt).toBeVisible();
  const caseNumber = receipt.locator('.p-report-receipt > b');
  await expect(caseNumber).toBeVisible();
  await expect(caseNumber).not.toHaveText('');
  const caseId = await caseNumber.innerText();
  await receipt.getByRole('button', { name: 'Готово' }).click();
  await expect(page.getByText('Диалог заблокирован: писать в него нельзя.')).toBeVisible();
  await logout(page);
  await login(page, 'tutor');
  await page.goto('/tutor/chats/c-1');
  await expect(page.getByLabel('Сообщение', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  await page.getByLabel('Причина жалобы').fill('Контрольная жалоба репетитора');
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  await expect(page.getByRole('dialog', { name: 'Жалоба отправлена' })).toBeVisible();
  await logout(page);
  await login(page, 'admin');
  await page.goto('/admin/disputes');
  await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
  await expect(page.getByText('Контрольная жалоба репетитора')).toBeVisible({ timeout: 20000 });
  await page.getByLabel('Номер обращения').fill(caseId);
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(page.getByText('Контрольная жалоба ученика')).toBeVisible();
  await expect(page.getByText('Контрольная жалоба репетитора')).toHaveCount(0);
  await page.getByRole('button', { name: 'Взять в работу' }).click();
  await page.getByRole('button', { name: 'Не подтвердить' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }).click();
  await expect(page.getByText('Нарушение не подтверждено', { exact: false })).toBeVisible();
});

test('отклонённый документ можно заменить по уведомлению без новой строки', async ({ browser, page, baseURL, isMobile }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(process.env.E2E_API_URL ?? '') || !local.test(baseURL ?? ''), 'Для проверки файла нужен локальный Django API');
  const file = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF') });
  const title = 'Синтетический диплом ' + (isMobile ? 'моб.' : 'наст.');
  await login(page, 'tutor');
  await page.goto('/tutor/documents');
  await page.getByLabel('Название документа (необязательно)').fill(title);
  await page.getByLabel('Загрузить документ').setInputFiles(file('blurred.pdf'));
  await expect(page.getByText(title, { exact: true })).toBeVisible({ timeout: 15_000 });
  const adminContext = await browser.newContext({ baseURL });
  try {
    const admin = await adminContext.newPage();
    await login(admin, 'admin');
    await admin.goto('/admin/documents');
    const card = admin.locator('.trk-card').filter({ hasText: title });
    await card.getByRole('button', { name: 'Отклонить документ' }).click();
    await card.getByLabel('Причина отклонения').selectOption('unreadable');
    await card.getByLabel('Комментарий (необязательно)').fill('Удалите блики на второй странице.');
    await card.getByRole('button', { name: 'Отклонить и сообщить' }).click();
    await expect(card.getByText('Отклонён', { exact: true })).toBeVisible();
    await page.goto('/tutor/notifications');
    const ref = page.getByRole('link', { name: /Нужно заменить документ/ }).first();
    await ref.click();
    await expect(page).toHaveURL(/\/tutor\/documents#replace-d-/);
    await expect(page.getByText('Комментарий: Удалите блики на второй странице.', { exact: true })).toBeVisible();
    await page.getByLabel('Заменить документ').setInputFiles(file('clear.pdf'));
    await expect(page.getByText('Замена отправлена на проверку', { exact: true })).toBeVisible();
    await expect(page.getByText(title, { exact: true })).toHaveCount(1);
    await expect(page.getByLabel('Заменить документ')).toHaveCount(0);
  } finally { await adminContext.close(); }
});

test('возвращённый отзыв редактируется и только исправленная версия становится публичной', async ({ browser, page, baseURL }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!local.test(api ?? '') || !local.test(baseURL ?? ''), 'Для проверки публикации нужен локальный Django API');
  const original = 'Синтетический отзыв по первой версии занятия.';
  const improved = 'Синтетический исправленный отзыв: упражнения помогли с темой.';
  await login(page, 'student');
  await page.goto('/me/lessons/l-4/review');
  await page.getByRole('radio', { name: /1 из 5/ }).check();
  await page.getByLabel('Ваш отзыв').fill(original);
  await page.getByRole('button', { name: 'Отправить отзыв' }).click();
  await expect(page.getByText('Сейчас он ждёт проверки.', { exact: false })).toBeVisible();
  const context = await browser.newContext({ baseURL });
  try {
    const admin = await context.newPage();
    await login(admin, 'admin');
    await admin.goto('/admin/reviews');
    const pending = admin.locator('.trk-card').filter({ hasText: original });
    await pending.getByRole('button', { name: 'Нужна доработка' }).click();
    await pending.getByLabel('Что нужно исправить').fill('Добавьте, что получилось разобрать.');
    await pending.getByRole('button', { name: 'Вернуть на доработку' }).click();
    await expect(pending).toHaveCount(0);
    await page.reload();
    await page.getByRole('link', { name: 'Исправить отзыв' }).click();
    await expect(page.getByText('Добавьте, что получилось разобрать.', { exact: false })).toBeVisible();
    await expect(page.getByLabel('Ваш отзыв')).toHaveValue(original);
    await page.getByRole('radio', { name: /4 из 5/ }).check();
    await page.getByLabel('Ваш отзыв').fill(improved);
    await page.getByRole('button', { name: 'Отправить исправленный отзыв' }).click();
    await expect(page.getByText('Сейчас он ждёт проверки.', { exact: false })).toBeVisible();
    expect(await (await page.request.get(api + '/tutors/ekaterina-morozova/reviews')).json()).toEqual([]);
    await admin.reload();
    await admin.locator('.trk-card').filter({ hasText: improved }).getByRole('button', { name: 'Опубликовать' }).click();
    await expect.poll(async () => (await (await page.request.get(api + '/tutors/ekaterina-morozova/reviews')).json())).toEqual([
      expect.objectContaining({ text: improved, rating: 4, revision: 2 }),
    ]);
  } finally { await context.close(); }
});
