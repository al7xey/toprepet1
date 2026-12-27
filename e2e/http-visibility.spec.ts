import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.skip(!process.env.E2E_API_URL, 'Нужна HTTP-сборка с тестовым Django');

test('до ответа API нет демо-анкет ни в выдаче, ни на странице преподавателя', async ({ page }) => {
  for (const path of ['/', '/for-repetitor', '/teachers', '/teachers/ekaterina-morozova/']) {
    const profile = path.startsWith('/teachers/');
    const endpoint = (url: URL) => url.pathname === (profile ? '/tutors/ekaterina-morozova' : '/tutors');
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route(endpoint, async (route) => {
      await pending;
      await route.fulfill(profile ? { status: 404, json: { message: 'Анкета недоступна' } } : { json: { items: [], total: 0, nextCursor: null } });
    });
    try {
      await Promise.all([page.waitForRequest((request) => endpoint(new URL(request.url()))), page.goto(path)]);
      await expect(page.locator('a.tc, #tutor-name')).toHaveCount(0);
      await expect(page).not.toHaveTitle(/Морозова/);
    } finally {
      release();
    }
    await expect(page.getByText(profile ? 'Анкета не найдена' : path === '/teachers' ? 'Репетиторы не найдены' : 'Анкеты скоро появятся', { exact: true })).toBeVisible();
    await page.unroute(endpoint);
  }
  // With the stub removed the same URL must render the actual backend result.
  await page.reload();
  await expect(page.locator('#tutor-name')).toHaveText('Екатерина Морозова');
  await expect(page.getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/Морозова/);
  await expectNoHorizontalScroll(page);
});

test('невидимая анкета не даёт начать отклик даже при статусе published', async ({ page }) => {
  await login(page, 'tutor');
  await page.route('**/tutor/placement', (route) => route.fulfill({ json: { published: true, visible: false } }));
  const now=Date.now();
  const valid = {
    id: 'renewal-example', subject: 'Английский язык', subjects: ['Английский язык'], level: '8 класс', goal: 'ОГЭ', description: 'Подготовиться',
    schedule: [], studentName: 'Ольга', studentId: '', budgetMax: null, createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 24*60*60*1000).toISOString(), status: 'open', responsesCount: 0,
  };
  // The actual HTTP DTO always supplies an expiry. A malformed response must
  // independently fail closed instead of being mistaken for a valid request.
  const malformed = {...valid, id:'malformed-expiry', expiresAt: 'invalid'};
  await page.route('**/requests?status=open*', (route) => route.fulfill({ json: [valid, malformed] }));
  const writes:string[]=[];
  await page.route('**/requests/*/responses', async route=>{
    if(route.request().method()==='POST'){writes.push(route.request().url());await route.abort();}
    else await route.continue();
  });
  const row=page.locator('[data-request-row="renewal-example"]');
  const malformedRow=page.locator('[data-request-row="malformed-expiry"]');
  await page.goto('/tutor/requests');
  await expect(page.locator('main').getByRole('link', { name: 'Размещение', exact: true })).toHaveAttribute('href', '/tutor/finance');
  await expect(row.getByRole('button', { name: 'Откликнуться', exact: true })).toBeDisabled();
  await expect(malformedRow.getByRole('button',{name:'Срок истек',exact:true})).toBeDisabled();
  // Direct links cannot bypass either placement or expiration control.
  await page.goto('/tutor/requests/renewal-example');
  await expect(row.getByRole('button',{name:'Откликнуться',exact:true})).toBeDisabled();
  await expect(page.getByRole('dialog',{name:'Отклик на заявку'})).toHaveCount(0);
  await page.goto('/tutor/requests/malformed-expiry');
  await expect(malformedRow.getByRole('button',{name:'Срок истек',exact:true})).toBeDisabled();
  await expect(page.getByRole('dialog',{name:'Отклик на заявку'})).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('TRD-447: ошибка решения видна внутри диалога и не переносится на другое решение', async ({ page }) => {
  await login(page, 'admin');
  const message = 'Не удалось сохранить решение';
  const date = new Date().toISOString();
  const api = process.env.E2E_API_URL;
  const dispute = { id: 'check-dialog', lessonId: 'check-lesson', reason: 'Не было занятия', text: 'Не удалось подключиться', status: 'open', createdAt: date, tutorReply: null, resolution: null };
  await page.route(api + '/admin/disputes', route => route.fulfill({ json: [{ ...dispute,
    lesson: { subject: 'Алгебра', start: date, studentName: 'Аня', tutorName: 'Борис', price: 1200 },
  }] }));
  // The second decision is safe to offer only after the actual dispute is
  // confirmed open, not when a stale response or missing object is unresolved.
  await page.route(api + '/disputes/check-dialog', route => route.fulfill({ json: dispute }));
  await page.route(api + '/admin/disputes/check-dialog/resolve', route => route.fulfill({ status: 400, json: { message } }));
  await page.goto('/admin/disputes');
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Решить в пользу ученика' }).click();
  await dialog.getByRole('button', { name: 'Подтвердить' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(message);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Решить в пользу репетитора' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('Liquid Glass: ждём ответ сервера до подключения линзы', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const downloads: string[] = [];
  page.on('request', request => {
    if (/glass-layer[-.]/.test(request.url())) downloads.push(request.url());
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/auth/me', async route => {
    await pending;
    await route.fulfill({ json: {
      id: 's-header', role: 'student', name: 'Ученик', email: 'header@example.invalid',
      emailVerified: true, timezone: 'Europe/Moscow', onboarded: true,
    } });
  });
  await page.route('**/tutors?*', route => route.fulfill({ json: { items: [], total: 0, nextCursor: null } }));
  const header = page.locator('.trh-public-nav > header');
  try {
    await Promise.all([page.waitForRequest('**/auth/me'), page.goto('/')]);
    await expect(header).toBeVisible();
    await expect(header).not.toHaveClass(/trh-glass-home/);
    await expect(header.locator('canvas')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(header.getByRole('link', { name: 'Кабинет', exact: true })).toBeVisible();
  await expect(header.locator('canvas')).toHaveCount(0);
  expect(downloads).toEqual([]);
});
