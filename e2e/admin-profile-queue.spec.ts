import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import { expectPointerHit, expectQueueFocusRing } from './pointer-geometry';
import type { AdminProfile } from '../frontend/src/new-design/api/types';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test.beforeEach(async ({ baseURL, page }) => {
  test.skip(
    !loopback.test(baseURL ?? '') || (!!api && !loopback.test(api)),
    'Только локальные тестовые данные',
  );
  await page
    .context()
    .route('**/*', (route) =>
      [baseURL, api].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
  await login(page, 'admin');
  await page.getByRole('link', { name: 'Анкеты', exact: true }).click();
  await expect(page).toHaveURL(/status=review/);
  await expect(page.locator('.trk-queue-summary')).toBeVisible();
});

async function selectStatus(page: Page, status: 'published' | 'hidden') {
  const select = page.getByRole('combobox', { name: 'Статус анкеты' });
  if (await select.isVisible()) {
    await select.selectOption(status);
    await expect(select).toHaveValue(status);
    return select;
  }
  const tab = page.getByRole('tab', {
    name: status === 'published' ? 'В каталоге' : 'Скрытые',
  });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return tab;
}

async function reachable(field: Locator) {
  await expect(field).toBeFocused({ timeout: 2000 });
  await expectPointerHit(field);
}

test('TRD-271: статус после обновления не теряется, адрес почты не попадает в URL', async ({
  page,
}) => {
  const status = await selectStatus(page, 'hidden');
  const search = page.getByLabel('Поиск анкеты');
  await search.fill('ekaterina@toprepet.ru');
  await expect(
    page.getByText('Ничего не нашлось', { exact: true }),
  ).toBeVisible();
  expect(decodeURIComponent(page.url())).not.toContain('ekaterina');
  await page.reload();
  await expect(page.locator('.trk-queue-summary')).toBeVisible();
  await expect(search).toHaveValue('');
  await expectNoHorizontalScroll(page);
  if (await page.getByRole('combobox', { name: 'Статус анкеты' }).isVisible())
    await expect(status).toHaveValue('hidden', { timeout: 1500 });
  else
    await expect(status).toHaveAttribute('aria-selected', 'true', {
      timeout: 1500,
    });
  await search.fill('несуществующий-предмет');
  await page.getByRole('button', { name: 'Показать все анкеты' }).click();
  await expect(page.locator('.trk-admin-row').first()).toBeVisible();
  await expect(search).toHaveValue('');
  expect(new URL(page.url()).searchParams.has('status')).toBe(false);
});

test('TRD-277: скрытие переводит к комментарию, отмена возвращает к анкете без решения', async ({
  page,
}) => {
  const status = await selectStatus(page, 'published');
  const search = page.getByLabel('Поиск анкеты');
  await search.fill('Екатерина Морозова');
  const row = page.locator('.trk-admin-row');
  await expect(row).toHaveCount(1);
  const original = await row.innerText();
  const decisions: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /^\/admin\/profiles\/[^/]+\/?$/.test(new URL(request.url()).pathname)) decisions.push(request.url());
  });
  await row.press('Enter');
  const dialog = page.getByRole('dialog');
  const hide = dialog.getByRole('button', { name: 'Скрыть', exact: true });
  const comment = dialog.getByLabel('Комментарий для репетитора');
  await dialog.getByText('Содержание анкеты', { exact: true }).click();
  await hide.press('Enter');
  await reachable(comment);
  await expect(
    dialog.getByRole('button', { name: 'Скрыть анкету' }),
  ).toBeDisabled();
  await comment.fill('Проверка отмены');
  await page.keyboard.press('Tab');
  const back = dialog.getByRole('button', { name: 'Назад' });
  await reachable(back);
  await back.press('Enter');
  await reachable(hide);
  await hide.press('Enter');
  await expect(comment).toHaveValue('');
  await page.keyboard.press('Escape');
  await reachable(row);
  await expect(search).toHaveValue('Екатерина Морозова');
  await expect(status).toBeVisible();
  await expect(row).toHaveText(original, { useInnerText: true });
  expect(decisions, 'Cancel must not submit a moderation decision').toEqual([]);
  await expectNoHorizontalScroll(page);
});

test('После сброса пустой выдачи первую анкету можно открыть с клавиатуры', async ({
  page,
}) => {
  await selectStatus(page, 'published');
  await page.getByLabel('Поиск анкеты').fill('несуществующий-предмет');
  await page.getByRole('button', { name: 'Показать все анкеты' }).press('Enter');
  const first = page.locator('.trk-admin-row').first();
  await expect(first).toBeVisible();
  await reachable(first);
  await expectQueueFocusRing(first);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await reachable(first);
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(first).toBeVisible();
  expect(new URL(page.url()).searchParams.has('status')).toBe(false);
});

test('После просмотра и решения фокус остаётся на анкете или переходит на соседнюю в текущем фильтре', async ({ page }) => {
  test.skip(!!api, 'Меняем только локальные демоданные');
  await selectStatus(page, 'published');
  const rows = page.locator('.trk-admin-row');
  const current = rows.nth(1);
  const name = await current.locator('b').first().innerText();
  const next = await rows.nth(2).locator('b').first().innerText();
  const dialog = page.getByRole('dialog');
  await current.press('Enter');
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await reachable(current);
  await expect(current).toContainText(name);
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Скрыть', exact: true }).press('Enter');
  await dialog.getByLabel('Комментарий для репетитора').fill('Уточните описание занятий');
  await dialog.getByRole('button', { name: 'Скрыть анкету' }).press('Enter');
  await expect(current).toContainText(next);
  await reachable(current);
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(current).toContainText(next);
  await selectStatus(page, 'hidden');
  await expect(page.getByRole('button', { name: 'Открыть анкету: ' + name })).toBeVisible();
});

test('Опубликованная проверенная анкета содержит одно действие скрытия и отдельное закрытие', async ({ page }) => {
  await selectStatus(page, 'published');
  const dialog = page.getByRole('dialog');
  const hide = dialog.getByRole('button', { name: 'Скрыть', exact: true });
  const approve = dialog.getByRole('button', { name: 'Одобрить', exact: true });
  const decisions: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /^\/admin\/profiles\/[^/]+\/?$/.test(new URL(request.url()).pathname)) decisions.push(request.url());
  });
  let row = page.locator('.trk-admin-row').first();
  if (api) {
    // seed_demo publishes profiles without recording a moderator's decision.
    // The real queue has both legitimate actions until the moderator approves.
    // Each CI viewport uses another still-unreviewed profile in its disposable DB.
    const response = await page.request.get(api + '/admin/profiles');
    expect(response.status()).toBe(200);
    const queue: AdminProfile[] = await response.json();
    const unchecked = queue.find(item => item.profile.status === 'published' &&
      item.profile.moderationPending && !item.profile.editingVersionState);
    expect(unchecked, 'A seeded published profile still needs moderation').toBeDefined();
    row = page.getByRole('button', { name: 'Открыть анкету: ' + unchecked!.profile.name });
    await expect(row).toContainText('Видна, ждёт проверки');
    await row.press('Enter');
    await expect(hide).toBeVisible();
    await expect(approve).toBeVisible();
    await expect(dialog.locator('.trk-modal-foot button')).toHaveCount(2);
    const saved = page.waitForResponse(item =>
      item.url() === api + '/admin/profiles/' + unchecked!.tutorId && item.request().method() === 'POST');
    await approve.press('Enter');
    const result = await saved;
    expect(result.status()).toBe(200);
    expect(await result.json()).toMatchObject({ status: 'published', moderationPending: false });
    await expect(dialog).toHaveCount(0);
    await expect(row).not.toContainText('ждёт проверки');
    expect(decisions).toEqual([api + '/admin/profiles/' + unchecked!.tutorId]);
  }
  await row.press('Enter');
  await expect(approve).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Оставить в каталоге' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator('.trk-modal-foot button')).toHaveCount(1);
  const [button, sheet] = await Promise.all([hide.boundingBox(), dialog.boundingBox()]);
  expect(button!.width).toBeLessThan(sheet!.width / 2);
  expect(button!.height).toBeGreaterThanOrEqual(44);
  await expect(hide).toBeInViewport({ ratio: 1 });
  const writesBeforeClose = [...decisions];
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await reachable(row);
  expect(decisions).toEqual(writesBeforeClose);
});

test('Пустая очередь проверки не маскируется списком опубликованных анкет', async ({ page }) => {
  test.skip(!!api, 'Контролируем пустую очередь локальных демоданных');
  await expect(page.getByText('Нет анкет на проверке', { exact: true })).toBeVisible();
  await expect(page.locator('.trk-admin-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Показать все анкеты' }).click();
  await expect(page.locator('.trk-admin-row').first()).toBeVisible();
  await page.getByRole('searchbox').fill('Морозова');
  await expect(page.locator('.trk-admin-row')).toHaveCount(1);
  await expect(page.locator('.trk-admin-row')).toContainText('Екатерина Морозова');
});
