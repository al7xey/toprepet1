import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.beforeEach(async ({ baseURL, page, context, viewport }) => {
  test.skip(!loopback.test(api ?? '') || !loopback.test(baseURL ?? ''), 'Только изолированный стенд PostgreSQL');
  test.skip(![320, 390, 1024, 1440].includes(viewport?.width ?? 0), 'Проверяем четыре основных размера');
  await context.route('**/*', (route) => [baseURL, api].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  await login(page, 'tutor');
});

test('имя, фото и управление показом видны на первом экране анкеты', async ({ page }) => {
  await page.goto('/tutor/profile');
  await expect(page.getByText('Видна ученикам', { exact: true })).toBeVisible();
  const name = page.getByRole('heading', { name: 'Екатерина Морозова' });
  const action = page.getByRole('button', { name: 'Скрыть анкету' });
  await expect(name).toBeInViewport({ ratio: 1 });
  await expect(action).toBeInViewport({ ratio: 1 });
  expect(await action.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return r.height >= 44 && el.contains(hit);
  })).toBe(true);
  const photo = page.getByRole('img', { name: 'Фото: Екатерина Морозова' });
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const [portrait, heading] = await Promise.all([photo.boundingBox(), name.boundingBox()]);
  expect(portrait!.x + portrait!.width).toBeLessThan(heading!.x);
  expect(heading!.y).toBeLessThan(portrait!.y + portrait!.height);
  await expect(page.locator('.trk-preview')).toHaveClass(/trk-card/);
  const intro = page.getByText('Бесплатное знакомство', { exact: true });
  await expect(intro).toHaveCSS('background-image', /linear-gradient/);
  await expect(page.locator('.trk-preview .ach .ic-sq').first()).toHaveCSS('background-image', /linear-gradient/);
  await expectNoHorizontalScroll(page);
});

test('не загрузившееся фото заменяется заглушкой, снова работает после обновления', async ({ page }) => {
  await page.goto('/tutor/profile');
  const photo = page.getByRole('img', { name: 'Фото: Екатерина Морозова' });
  const src = await photo.evaluate((img: HTMLImageElement) => img.src);
  await page.route(src, (route) => route.abort('failed'));
  await page.reload();
  await expect(page.getByText('Фото не загрузилось', { exact: true })).toBeAttached();
  await expect(photo).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Екатерина Морозова' })).toBeInViewport({ ratio: 1 });
  await page.unroute(src);
  await page.reload();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByText('Фото не загрузилось', { exact: true })).toHaveCount(0);
});

test('сбой проверки видимости можно повторить с клавиатуры', async ({ page }) => {
  let failures = 2;
  await page.route(api + '/tutor/placement', (route) => failures-- > 0 ? route.abort('failed') : route.continue());
  await page.goto('/tutor/profile');
  const status = page.locator('.trk-profile-status').getByRole('status');
  await expect(status).toHaveText('Не удалось проверить видимость');
  const retry = page.getByRole('button', { name: 'Проверить ещё раз' });
  const openPublic = page.getByRole('link', { name: 'Открыть как ученик' });
  await expect(openPublic).toHaveCount(0);
  await retry.press('Enter');
  await expect(retry).toBeFocused();
  await retry.press('Enter');
  await expect(status).toHaveText('Видна ученикам');
  await expect(status).toBeFocused();
  await expect(openPublic).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('снятая модератором анкета не предлагает возобновить показ', async ({ baseURL, browser, page, viewport }) => {
  test.skip(viewport?.width !== 390, 'Использует состояние одной анкеты в изолированном стенде');
  const admin = await browser.newContext({ baseURL });
  const ownerHeaders = { Origin: baseURL! };
  const slug = 'ekaterina-morozova';
  const visibility = `${api}/tutor/profile/visibility`;
  const moderation = `${api}/admin/profiles/${slug}`;
  try {
    const adminPage = await admin.newPage();
    await login(adminPage, 'admin');
    const paused = await page.request.put(visibility, { headers: ownerHeaders, data: { paused: true } });
    expect(paused.ok()).toBe(true);
    const hidden = await admin.request.post(moderation, { headers: ownerHeaders, data: { approve: false, note: 'Уточните краткое описание.' } });
    expect(hidden.ok()).toBe(true);
    expect(await hidden.json()).toMatchObject({ status: 'hidden', ownerPaused: true });
    await page.goto('/tutor/profile');
    await expect(page.getByText('Не видна ученикам', { exact: true })).toBeVisible();
    await expect(page.locator('.trk-profile-status').getByText('Скрыта', { exact: true })).toHaveCSS('background-image', /linear-gradient/);
    await expect(page.getByRole('button', { name: 'Возобновить показ' })).toHaveCount(0);
    await expect(page.getByRole('alert').getByText(/Уточните краткое описание/)).toBeInViewport();
    await expect(page.getByRole('link', { name: 'Исправить', exact: true })).toBeInViewport({ ratio: 1 });
  } finally {
    await admin.request.post(moderation, { headers: ownerHeaders, data: { approve: true } });
    await page.request.put(visibility, { headers: ownerHeaders, data: { paused: false } });
    await admin.close();
  }
});
