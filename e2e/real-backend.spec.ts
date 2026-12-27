import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { login, account } from './real-browser-accounts';

// These scenarios share a seeded database and change the same tutor profile.
test.describe.configure({ mode: 'serial' });

/**
 * Сквозной сценарий против настоящего Django: сайт собран с VITE_API_URL, база с демо-данными.
 * Запускается скриптом `bash backend/scripts/e2e.sh`; без E2E_API_URL пропускается.
 */
test.skip(!process.env.E2E_API_URL, 'нужен E2E_API_URL: запускайте через backend/scripts/e2e.sh');
test.skip(({ isMobile }) => isMobile, 'сценарий один, на компьютере');

test('Django: лендинги показывают ошибку API вместо устаревшей подборки', async ({ page }) => {
  const endpoint = (url: URL) => url.pathname === '/tutors';
  for (const path of ['/', '/for-repetitor']) {
    await page.route(endpoint, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Подборка временно недоступна' }) }));
    await page.goto(path);
    await expect(page.getByRole('alert')).toContainText('Подборка временно недоступна');
    await expect(page.locator('a.tc')).toHaveCount(0);
    await page.unroute(endpoint);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route(endpoint, async (route) => { await pending; await route.continue(); });
    await page.getByRole('button', { name: 'Повторить', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Загрузка', exact: true })).toBeVisible();
    await expect(page.locator('a.tc')).toHaveCount(0);
    release();
    await expect(page.locator('a.tc').first()).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.unroute(endpoint);
    await page.route(endpoint, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, nextCursor: null }) }));
    await page.goto(path);
    await expect(page.getByText('Анкеты скоро появятся', { exact: true })).toBeVisible();
    await expect(page.locator('a.tc')).toHaveCount(0);
    await page.unroute(endpoint);
  }
});

test('Django: ошибка нового поиска скрывает старые карточки и позволяет повторить', async ({ page }) => {
  await page.goto('/teachers');
  await expect(page.locator('a.tc').first()).toBeVisible();
  const failedQuery = 'несуществующий-преподаватель-123456789';
  const endpoint = (url: URL) => url.pathname === '/tutors' && url.searchParams.get('query') === failedQuery;
  await page.route(endpoint, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Поиск временно недоступен' }) }));
  await page.getByRole('searchbox').fill(failedQuery);
  await page.getByRole('searchbox').press('Enter');
  await expect(page.getByRole('alert')).toContainText('Поиск временно недоступен');
  await expect(page.locator('a.tc')).toHaveCount(0);
  await page.unroute(endpoint);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByText('Репетиторы не найдены', { exact: true })).toBeVisible();
  await expect(page.locator('a.tc')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('searchbox').fill('Соколова');
  await page.getByRole('searchbox').press('Enter');
  await expect(page.locator('a.tc').first()).toContainText('Соколова');
});

test('Django: вход → мгновенная запись и сообщение обеим сторонам → админ видит отмену', async ({ page, context }) => {
  const cardReads: string[] = [];
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/me/cards') cardReads.push(request.url()); });
  await page.goto('/login');
  await page.locator('input[type=email]').fill(account('student').email);
  await page.locator('input[type=password]').fill(randomBytes(32).toString('base64url'));
  await page.locator('main button[type=submit]').click();
  await expect(page.getByText('Неверная почта или пароль')).toBeVisible();

  await login(page, 'student');
  await expect(page).toHaveURL(/\/me\/account$/);

  await page.goto('/teachers/ekaterina-morozova/');
  await page.getByRole('button',{name:'Расписание',exact:true}).click();
  await expect(page.getByRole('region',{name:'Расписание занятий'})).toBeVisible();
  await page.getByRole('region',{name:'Расписание занятий'}).locator('.slot:not([disabled])').first().click();
  await page.getByRole('link', { name: /Записаться/ }).first().click();
  await expect(page).toHaveURL(/\/book\/ekaterina-morozova/);
  await page.getByText(/Согласен/).first().click();
  const sent = page.waitForRequest((request) => request.method() === 'POST' && new URL(request.url()).pathname === '/bookings');
  await page.getByRole('button', { name: 'Записаться', exact: true }).click();
  const booking = (await sent).postDataJSON();
  expect(booking).not.toHaveProperty('cardId');
  expect(booking).toHaveProperty('expectedPrice');
  const start = new Date(booking.start);
  const eventTime = new Intl.DateTimeFormat('ru-RU', {
    day:'2-digit', month:'2-digit', year:'numeric',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Europe/Moscow',
  });
  const parts = Object.fromEntries(eventTime.formatToParts(start).map(({type,value})=>[type,value]));
  const message = `Запись подтверждена: урок, ${parts.day}.${parts.month}.${parts.year} в ${parts.hour}:${parts.minute} МСК.`;
  await expect(page).toHaveURL(/\/done/);
  await expect(page.getByRole('heading', { level: 1, name: 'Запись подтверждена' })).toBeVisible();
  expect(cardReads).toEqual([]);

  const lessonId = new URL(page.url()).searchParams.get('lesson')!;
  await page.getByRole('link', { name: 'Открыть чат' }).click();
  await expect(page).toHaveURL(/\/me\/chats\/c-[^/]+$/);
  const chatId = new URL(page.url()).pathname.split('/').at(-1);
  const event = page.locator('.tg-sys').and(page.getByText(message,{exact:true}));
  await expect(event).toHaveCount(1);

  await context.clearCookies();
  await login(page, 'tutor');
  await page.goto(`/tutor/lessons/${lessonId}`);
  await expect(page.getByText('Подтверждён', { exact:true })).toBeVisible();
  const lessonState = await page.request.get(process.env.E2E_API_URL+'/lessons/'+lessonId);
  expect(lessonState.status()).toBe(200);
  expect(await lessonState.json()).toMatchObject({id:lessonId,status:'confirmed'});
  await expect(page.getByRole('button', { name: 'Подтвердить', exact: true })).toHaveCount(0);
  await page.goto(`/tutor/chats/${chatId}`);
  await expect(event).toHaveCount(1);

  await context.clearCookies();
  await login(page, 'admin');
  await expect(page).toHaveURL(/\/admin/);
  await page.goto('/admin/cancellations');
  await expect(page.getByText('Заболел ребёнок')).toBeVisible();
});

test('Django: смена ставки не бронирует урок, пока семья ещё раз не согласится', async ({ page, playwright }) => {
  const api = await playwright.request.newContext({
    baseURL: process.env.E2E_API_URL,
    extraHTTPHeaders: { Origin: process.env.E2E_BASE_URL! },
  });
  const tutorId = 'ekaterina-morozova';
  try {
    expect((await api.post('/auth/login', { data: account('tutor') })).ok()).toBe(true);
    const oldPrice = (await (await api.get(`/tutors/${tutorId}`)).json()).studentPrice;
    const updatedPrice = oldPrice + 300;
    await login(page, 'student');
    await page.goto(`/book/${tutorId}?kind=regular`);
    await page.locator('.slot:not([disabled])').first().click();
    const agree = page.getByRole('checkbox', { name: /Согласен/ });
    const agreementLabel = page.getByText('Согласен(на) с правилами', { exact: false });
    await agreementLabel.click();
    expect((await api.patch('/tutor/profile', { data: { price: updatedPrice } })).ok()).toBe(true);
    try {
      await page.getByRole('button', { name: 'Записаться', exact: true }).click();
      await expect(page.getByText('Стоимость изменилась. Проверьте сумму и подтвердите запись ещё раз.')).toBeVisible();
      await expect(page.locator('.trk-total')).toContainText(new RegExp(String(updatedPrice).split('').join('\\s*')));
      await expect(agree).not.toBeChecked();
      await agreementLabel.click();
      await page.getByRole('button', { name: 'Записаться', exact: true }).click();
      await expect(page).toHaveURL(/\/done/);
    } finally {
      expect((await api.patch('/tutor/profile', { data: { price: oldPrice } })).ok()).toBe(true);
    }
  } finally {
    await api.dispose();
  }
});

test('Django: приватное фото чата загружается с cookie и недоступно гостю', async ({ page, request }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 8; canvas.height = 8;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'blue'; ctx.fillRect(0, 0, 8, 8);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles({ name: 'private.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
  await expect(page.getByRole('button',{name:'Отправить',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Отправить фото',exact:true}).click();
  const photo = page.getByAltText('Фото в сообщении').last();
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  const url = await photo.getAttribute('src');
  expect(url).toMatch(/\/conversations\/c-1\/messages\/.+\/image$/);
  const denied = await request.get(url!);
  expect(denied.status()).toBe(401);
});


test('Django: загрузка и проверка документа через кабинеты', async ({ page, context, request }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/documents');
  await page.locator('input[type=file]').setInputFiles({ name: 'integration-proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF') });
  await expect(page.getByText('integration-proof', { exact: true })).toBeVisible();
  const file = page.locator('.trk-card').filter({ hasText: 'integration-proof' }).getByRole('link', { name: 'Скачать документ' });
  const url = await file.getAttribute('href');
  expect((await request.get(url!)).status()).toBe(401);
  await context.clearCookies();
  await login(page, 'admin');
  await page.goto('/admin/documents');
  const card = page.locator('.trk-card').filter({ hasText: 'integration-proof' });
  await card.getByRole('button', { name: 'Подтвердить документ' }).click();
  await expect(card.getByText('Проверен', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Обновить очередь' }).click();
  await expect(page.getByText('integration-proof', { exact: true })).toHaveCount(0);
  await context.clearCookies();
  await login(page, 'tutor');
  await page.goto('/tutor/documents');
  const ownCard = page.locator('.trk-card').filter({ hasText: 'integration-proof' });
  const docId = new URL(url!).pathname.split('/')[2];
  const deletion = '**/tutor/documents/' + docId;
  await page.route(deletion, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Хранилище временно недоступно' }) }));
  await ownCard.getByRole('button', { name: 'Удалить документ' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(dialog.getByText('Хранилище временно недоступно')).toBeVisible();
  await dialog.getByRole('button', { name: 'Не сейчас' }).click();
  await page.unroute(deletion);
  await ownCard.getByRole('button', { name: 'Удалить документ' }).click();
  await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(ownCard).toHaveCount(0);
  expect((await page.request.get(url!)).status()).toBe(404);
});


test('Django: обновление очереди заменяет устаревший статус документа', async ({ page, context }) => {
  await login(page, 'tutor');
  const origin = new URL(page.url()).origin;
  const api = process.env.E2E_API_URL!;
  const changed = await page.request.patch(api + '/tutor/profile', { data: { headline: 'Обновлённая анкета для проверки' }, headers: { Origin: origin } });
  expect(changed.ok()).toBe(true);
  await page.goto('/tutor/documents');
  await page.locator('input[type=file]').setInputFiles({ name: 'status-refresh.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  const file = page.locator(".trk-card").filter({ hasText: "status-refresh" }).last().getByRole('link', { name: 'Скачать документ' });
  const url = await file.getAttribute('href');
  const id = new URL(url!).pathname.split('/')[2];
  await context.clearCookies();
  await login(page, 'admin');
  await page.goto('/admin/documents');
  const row = page.locator('.wr-doc-review').filter({ has: page.locator(`a[href*="${id}"]`) });
  await expect(row.getByText('Ожидает проверки')).toBeVisible();
  const reviewed = await page.request.post(api + '/admin/documents/' + id, { data: { approve: true, expectedRevision: 1 }, headers: { Origin: origin } });
  expect(reviewed.ok()).toBe(true);
  const queue = (url: URL) => url.pathname === '/admin/documents';
  await page.route(queue, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Очередь временно недоступна' }) }));
  await page.getByRole('button', { name: 'Обновить очередь' }).click();
  await expect(page.getByRole('alert').getByText('Очередь временно недоступна')).toBeVisible();
  await page.unroute(queue);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  // проверенный документ уходит из очереди, а не остаётся со старым статусом
  await expect(row).toHaveCount(0);
});

test('Django: сбой проверки входа не завершает сессию и допускает повтор', async ({ page }) => {
  test.skip(true, 'Раздел «Оплата занятий» убран из сервиса.');
  await login(page, 'student');
  await page.route('**/auth/me', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Проверка входа временно недоступна' }) }));
  await page.goto('/me/payments');
  await expect(page.getByRole('alert')).toContainText('Проверка входа временно недоступна');
  expect(new URL(page.url()).pathname).toBe('/me/payments');
  await page.unroute('**/auth/me');
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Платежи', exact: true })).toBeVisible();
});

test('Django: отложенный ответ до входа не сбрасывает новую сессию', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/auth/me', async (route) => { if (route.request().method() !== 'GET') return route.continue(); await held; await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }); });
  await login(page, 'student');
  await expect(page.getByRole('heading', { name: 'Профиль', exact: true })).toBeVisible();
  await expect(page.getByRole('region',{name:'Личные данные'})).toContainText(account('student').email);
  release();
  // Allow the deliberately delayed initial auth response to finish and React to commit.
  await page.waitForTimeout(350);
  await expect(page.getByRole('heading', { name: 'Профиль', exact: true })).toBeVisible();
  await expect(page.getByRole('region',{name:'Личные данные'})).toContainText(account('student').email);
});

test('Django: ошибка выхода видна и сессия остаётся действующей', async ({ page }) => {
  test.skip(true, 'Раздел «Оплата занятий» убран из сервиса.');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page, 'student');
  await page.goto('/me/account/settings');
  await page.route('**/auth/logout', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Выход временно недоступен' }) }));
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(dialog).toContainText('Выход временно недоступен');
  await page.unroute('**/auth/logout');
  await dialog.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/me/payments');
  await expect(page).toHaveURL(/\/login\?next=/);
  expect(errors).toEqual([]);
});
