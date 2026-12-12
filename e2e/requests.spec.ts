import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test('каталог → написать без заявки и без слота → репетитор видит сообщение', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  await page.getByRole('searchbox').fill('Морозова');
  await page.getByRole('searchbox').press('Enter');
  await page.locator('a.tc[href$="/ekaterina-morozova/"]').click();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Написать', exact: true }).click();
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const text = 'Подскажите, готовите к устной части ОГЭ?';
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
  await page.context().clearCookies();
  await logout(page);
  await login(page, 'tutor');
  await page.goto('/tutor/chats');
  await page.locator('.tg-row').filter({ hasText: text }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
});

async function localGet(page: Page, api: string, path: string) {
  const response = await page.request.get(api + path);
  expect(response.status(), path).toBe(200);
  return response.json();
}

test('заявка ученика → отклик репетитора → принять и написать без записи', async ({ page, isMobile, baseURL }) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(api) && (!local.test(api ?? '') || !local.test(baseURL ?? '')), 'Реальный API разрешён только на локальном стенде');
  const student = api ? (isMobile ? 'irina.demo@mail.ru' : 'sergey.demo@mail.ru') : 'student';
  const suffix = isMobile ? ' Готовлюсь с телефона.' : ' Готовлюсь с компьютера.';
  const description = 'Нужна подготовка к ОГЭ: разобрать темы, которые не получаются, и решать варианты.' + suffix;
  const text = 'Расскажите, как проходит диагностика?' + suffix;
  const proposal = 'Здравствуйте! Подготовлю к ОГЭ по шагам, начнём с диагностики.';
  const tutorId = 'ekaterina-morozova';
  const chatForTutor = { tutorId };
  const writes: string[] = [];
  if (api) {
    await page.route('**/*', (route) =>
      [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
    );
    page.on('request', (request) => {
      if (request.url().startsWith(api + '/') && request.method() !== 'GET') {
        writes.push(new URL(request.url()).pathname);
      }
    });
  }
  await login(page, student);
  await page.goto('/');
  await page.locator('.p-home-request').getByRole('link', { name: 'Создать заявку' }).click();
  await page.getByRole('button', { name: 'Английский язык', exact: true }).click();
  await page.getByRole('button', { name: '5–9 класс', exact: true }).click();
  await page.getByRole('button', { name: 'Подготовка к ОГЭ или ЕГЭ' }).click();
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('button', { name: 'Будни вечером' }).click();
  const tooLongDescription = 'а'.repeat(3001);
  await page.getByLabel('Описание задачи').fill(tooLongDescription);
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  await expect(page.getByText('Сократите описание до 3000 символов')).toBeVisible();
  await expect(page.getByLabel('Описание задачи')).toHaveValue(tooLongDescription);
  await page.getByLabel('Описание задачи').fill(description);
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  // The confirmation overlay precedes navigation. Wait for the loaded detail, not just a URL change.
  await expect(page.getByRole('heading', { name: 'Ваша заявка', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
  const requestUrl = page.url();
  await expect(page.getByText('Откликов пока нет')).toBeVisible();
  await page.context().clearCookies();
  await logout(page);

  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  await page.getByRole('article').filter({ has: page.getByText(description, { exact: true }) })
    .getByRole('button', { name: 'Откликнуться', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Ваша цена за урок, ₽').fill('1700');
  const tooLongResponse = 'я'.repeat(2001);
  await dialog.getByLabel('Сообщение ученику').fill(tooLongResponse);
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog.getByText('Сократите сообщение до 2000 символов')).toBeVisible();
  await expect(dialog.getByLabel('Сообщение ученику')).toHaveValue(tooLongResponse);
  await dialog.getByLabel('Сообщение ученику').fill(proposal);
  // несколько окошек подряд: выбранные подсвечиваются все
  await dialog.locator('.slot:not([disabled])').nth(0).click();
  await dialog.locator('.slot:not([disabled])').nth(1).click();
  await expect(dialog.locator('.slot.sel')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.context().clearCookies();
  await logout(page);

  await login(page, student);
  await page.goto(requestUrl);
  await expect(page.getByText(proposal, { exact: true })).toBeVisible();
  if (api) {
    const id = new URL(requestUrl).pathname.split('/').pop();
    expect(await localGet(page, api, `/requests/${id}/responses`)).toEqual([
      expect.objectContaining({ tutorId, status: 'sent', message: proposal, slots: [expect.any(String), expect.any(String)] }),
    ]);
    expect(await localGet(page, api, '/me/conversations')).not.toContainEqual(expect.objectContaining(chatForTutor));
  }
  await expectNoHorizontalScroll(page);
  await expect(page.locator('a[href^="/book/"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Принять и написать' }).click();
  await expect(page.getByLabel('Сообщение', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const chatUrl = page.url();
  const chatId = new URL(chatUrl).pathname.split('/').pop();
  const messages = `/conversations/${chatId}/messages`;
  if (api) expect(await localGet(page, api, messages)).toEqual([]);
  await page.getByLabel('Сообщение', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible();
  await page.goto(requestUrl);
  await expect(page.getByText('Отклик принят', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Открыть чат' }).click();
  await expect(page.locator('.tg-thread').getByText(text)).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(chatUrl);

  if (api) {
    expect((await localGet(page, api, '/me/conversations')).filter((chat: { tutorId: string }) => chat.tutorId === tutorId))
      .toEqual([expect.objectContaining({ id: chatId, ...chatForTutor })]);
    expect(await localGet(page, api, '/me/lessons?scope=upcoming')).toEqual([]);

    await page.context().clearCookies();
    await login(page, 'tutor');
    await page.goto('/tutor/chats');
    await page.locator('.tg-row').filter({ hasText: text }).click();
    await expect(page).toHaveURL(baseURL + '/tutor/chats/' + chatId);
    await expect(page.locator('.tg-thread').getByText(text, { exact: true })).toBeVisible();
    expect(await localGet(page, api, messages)).toEqual([expect.objectContaining({ text })]);

    const reply = 'На диагностике решим несколько задач и обсудим ошибки.';
    await page.getByLabel('Сообщение', { exact: true }).fill(reply);
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(page.locator('.tg-thread').getByText(reply, { exact: true })).toBeVisible();
    await page.context().clearCookies();
    await login(page, student);
    await page.goto(chatUrl);
    await expect(page.locator('.tg-thread').getByText(reply, { exact: true })).toBeVisible();
    expect(await localGet(page, api, messages)).toEqual([expect.objectContaining({ text }), expect.objectContaining({ text: reply })]);
    expect(writes.filter((path) => /^\/(bookings|payments)(\/|$)/.test(path))).toEqual([]);
  }
});

test('заявка со своим предметом видна репетитору, а несколько предметов выбираются сразу', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/requests/new');
  const physics = page.getByRole('button', { name: 'Физика', exact: true });
  await physics.click();
  await expect(physics).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Другой предмет', exact: true }).click();
  await page.getByLabel('Какой предмет').fill('Шахматы');
  await page.getByRole('button', { name: 'Студент', exact: true }).click();
  await page.getByRole('button', { name: 'Домашние задания' }).click();
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('button', { name: 'Выходные' }).click();
  await page.getByLabel('До, ₽').fill('900');
  await page.getByLabel('Описание задачи').fill('Хочу научиться играть');
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  // The confirmation overlay precedes navigation. Wait for the loaded detail, not just a URL change.
  await expect(page.getByRole('heading', { name: 'Ваша заявка', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/me\/requests\/(?!new)[^/]+$/);
  await expect(page.getByText('Физика, Шахматы').first()).toBeVisible();
  await expect(page.getByText('до 900 ₽').first()).toBeVisible();
  await page.context().clearCookies();
  await logout(page);

  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  await expect(page.getByText('Хочу научиться играть')).toBeVisible();
  await expect(page.getByText('Физика, Шахматы').first()).toBeVisible();
});
