import { expect, test, type Page, type Route } from '@playwright/test';
import type { User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const apiOrigin = process.env.E2E_API_URL;
const profile: User = {
  id: 'settings-fixture', role: 'student', name: 'Проверочный аккаунт',
  email: 'settings@example.invalid', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true,
};
const settingsPath = '/me/account/settings';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uYAAAAASUVORK5CYII=';
const portrait = `data:image/png;base64,${png}`;

type Respond = (data?: unknown, status?: number) => Promise<void>;
const deferred = () => {
  let release!: () => void;
  const pending = new Promise<void>((ready) => { release = ready; });
  return { pending, release };
};
async function stubApi(page: Page, readUser: () => User, handle: (path: string, method: string, route: Route, respond: Respond) => Promise<void>) {
  await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route) => {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': request.headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type',
      'access-control-allow-methods': 'GET, PATCH, POST, OPTIONS',
    };
    const respond: Respond = (json, status = 200) => json === undefined ? route.fulfill({ status, headers }) : route.fulfill({ json, status, headers });
    if (request.method() === 'OPTIONS') return respond(undefined, 204);
    const { pathname } = new URL(request.url());
    if (pathname === '/auth/me') return respond(readUser());
    return handle(pathname, request.method(), route, respond);
  });
}

test.describe('Настройки аккаунта при медленных ответах', () => {
  test.skip(!apiOrigin, 'Требуется HTTP-сборка; используются только синтетические данные');

  test('сохранение первой версии не закрывает редактор с более свежими именем и поясом', async ({ page }) => {
    const first = deferred();
    const writes: unknown[] = [];
    let saved = profile;
    await stubApi(page, () => saved, async (path, method, route, respond) => {
      if (path !== '/me' || method !== 'PATCH') return respond([]);
      const input = route.request().postDataJSON();
      writes.push(input);
      if (writes.length === 1) await first.pending;
      saved = { ...saved, ...input };
      return respond(saved);
    });
    await page.goto(settingsPath + '?section=data');
    const fields = page.getByRole('main');
    const name = fields.getByRole('textbox', { name: 'Имя', exact: true });
    const zone = fields.getByLabel('Часовой пояс');
    await name.fill('Первый вариант');
    await zone.selectOption('Europe/Samara');
    const requested = page.waitForRequest((req) => req.method() === 'PATCH' && req.url().endsWith('/me'));
    await name.press('Enter');
    await requested;
    try {
      await name.fill('Свежее имя');
      await zone.selectOption('Asia/Omsk');
    } finally { first.release(); }
    await expect(page.getByText('Отправленная версия сохранена. Новые правки ещё не сохранены.')).toBeVisible({ timeout: 5000 });
    await expect(name).toHaveValue('Свежее имя');
    await expect(zone).toHaveValue('Asia/Omsk');
    await name.press('Enter');
    await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Личные данные' }).press('Enter');
    await expect(name).toHaveValue('Свежее имя');
    await expect(zone).toHaveValue('Asia/Omsk');
    expect(writes).toEqual([{ name: 'Первый вариант', timezone: 'Europe/Samara' }, { name: 'Свежее имя', timezone: 'Asia/Omsk' }]);
    await expectNoHorizontalScroll(page);
  });

  for (const late of ['photo', 'data'] as const) test(`запоздавший ответ ${late === 'photo' ? 'фото' : 'личных данных'} не затирает другое изменение`, async ({ page }) => {
    const hold = deferred();
    let saved = profile;
    await stubApi(page, () => saved, async (path, method, route, respond) => {
      if (path === '/me/photo' && method === 'POST') {
        saved = { ...saved, photo: portrait };
        const snapshot = saved;
        if (late === 'photo') await hold.pending;
        return respond(snapshot);
      }
      if (path === '/me' && method === 'PATCH') {
        saved = { ...saved, ...route.request().postDataJSON() };
        const snapshot = saved;
        if (late === 'data') await hold.pending;
        return respond(snapshot);
      }
      return respond([]);
    });
    await page.goto(settingsPath + '?section=data');
    const name = page.getByRole('textbox', { name: 'Имя', exact: true });
    const zone = page.getByLabel('Часовой пояс');
    const upload = async () => {
      const requested = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/me/photo'));
      await page.getByLabel('Изменить фото').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await requested;
    };
    const patch = async () => {
      await name.fill('Новое имя'); await zone.selectOption('Europe/Samara');
      const requested = page.waitForRequest((req) => req.method() === 'PATCH' && req.url().endsWith('/me'));
      await name.press('Enter');
      await requested;
    };
    const savedToast = page.getByText('Изменения сохранены', { exact: true });
    const photoToast = page.getByText('Фото обновлено', { exact: true });
    try {
      if (late === 'photo') { await upload(); await patch(); await expect(savedToast).toBeVisible(); }
      else { await patch(); await upload(); await expect(photoToast).toBeVisible(); }
    } finally { hold.release(); }
    await expect(late === 'photo' ? photoToast : savedToast).toBeVisible({ timeout: 5000 });
    // Reopen in the same SPA session: a page reload would mask a stale client snapshot.
    if (await name.isVisible()) await page.getByRole('button', { name: 'Назад', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Личные данные' }).press('Enter');
    await expect(name).toHaveValue('Новое имя');
    await expect(zone).toHaveValue('Europe/Samara');
    await expect(page.locator('.trk-settings-who img')).toHaveAttribute('src', portrait);
  });

  test('неверный текущий пароль сохраняет поля, а неизвестный результат защищает от повторной отправки', async ({ page }) => {
    let attempt = 0;
    await stubApi(page, () => profile, async (path, method, _route, respond) => {
      if (path !== '/me/password' || method !== 'POST') return respond([]);
      attempt += 1;
      if (attempt === 1) return respond({ message: 'Текущий пароль указан неверно' }, 400);
      if (attempt === 2) return respond({ message: 'Сервис временно недоступен' }, 503);
      return respond({ ok: true });
    });
    await page.goto(settingsPath + '?section=password');
    const current = page.getByLabel('Текущий пароль');
    const next = page.getByLabel('Новый пароль');
    await current.fill('wrong-test-value'); await next.fill('New-fixture-value-2042');
    await next.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Текущий пароль указан неверно');
    await expect(current).toBeFocused({ timeout: 5000 });
    await expect(current).toHaveAccessibleDescription('Текущий пароль указан неверно');
    await expect(next).toHaveValue('New-fixture-value-2042');
    await current.fill('current-test-value');
    await next.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Не удалось подтвердить смену пароля');
    await expect(next).toHaveCount(0);
    await expect(current).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Сменить пароль', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Восстановить пароль', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'К настройкам', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
    expect(attempt).toBe(2);
    await expectNoHorizontalScroll(page);
  });

  test('подтвержденная смена пароля возвращает в настройки после единственного POST', async ({page}) => {
    let attempt=0;
    await stubApi(page, () => profile, async (path, method, _route, respond) => {
      if(path !== '/me/password' || method !== 'POST') return respond([]);
      attempt++; return respond({ok:true});
    });
    await page.goto(settingsPath+'?section=password');
    await page.getByLabel('Текущий пароль').fill('current-test-value');
    await page.getByLabel('Новый пароль').fill('New-fixture-value-2042');
    await page.getByRole('button',{name:'Сменить пароль',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();
    await expect(page.getByText('Пароль изменён',{exact:true})).toBeVisible();
    expect(attempt).toBe(1);
  });
});
