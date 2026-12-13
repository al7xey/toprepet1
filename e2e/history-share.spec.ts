import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const server = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
async function prepare(page: Page, teacher: Page) {
  await login(teacher, 'tutor');
  await teacher.goto('/tutor/lessons/l-4');
  await teacher.getByLabel('Что разобрали').fill('Синтетический итог для выбора репетитора');
  await teacher.getByRole('button', { name: /Сохранить итог|Обновить итог/ }).click();
  await expect(teacher.getByText('Итог занятия сохранён, ученик его увидит', { exact: true })).toBeVisible();
  if (teacher === page) await logout(page);
  await login(page, 'student');
  // Stop the optional summary until pointer-down: it used to move the record mid-click.
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  if (server) {
    await page.route(server + '/me/learning-summary', async route => {
      await wait;
      await route.continue();
    }, { times: 1 });
  }
  const record = page.locator('.lh-record').filter({ hasText: 'Разобрали: Синтетический итог для выбора репетитора' });
  const pick = record.getByRole('checkbox', { name: 'Выбрать для передачи', exact: true });
  try {
    await page.goto('/me/history');
    await expect(pick).toBeVisible();
    if (server) {
      const rect = (await pick.boundingBox())!;
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      release();
      await expect(page.getByRole('region', { name: 'Сводка' })).toBeVisible();
      await page.mouse.up();
      await expect(pick).toBeChecked();
      await pick.press('Space');
      await expect(pick).not.toBeChecked();
    }
  } finally { release(); }
  const label = record.getByText('Выбрать для передачи', { exact: true });
  if (test.info().project.use.hasTouch) await label.tap();
  else await label.click();
  await expect(pick).toBeChecked();
  const launch = page.getByRole('button', { name: 'Передать другому репетитору' });
  await expect(launch).toBeInViewport({ ratio: 1 });
  await launch.click({ trial: true });
}

async function setup(page: Page, browser: import('@playwright/test').Browser, baseURL: string | undefined) {
  test.skip(!loopback.test(baseURL ?? '') || (!!server && (!loopback.test(server) || process.env.E2E_NEW_PHASE !== 'history-share')), 'Только синтетические данные на отдельной локальной базе');
  const teacher = server ? await browser.newPage({ baseURL, viewport: page.viewportSize() }) : page;
  try { await prepare(page, teacher); } finally { if (teacher !== page) await teacher.close(); }
}

test('В отменённой передаче старый получатель не переходит в новое окно', async ({ page, browser, baseURL }) => {
  await setup(page, browser, baseURL);
  const launch = page.getByRole('button', { name: 'Передать другому репетитору' });
  const dialog = page.getByRole('dialog', { name: 'Передать записи репетитору' });
  const recipient = dialog.getByLabel('Репетитор', { exact: true });
  const confirm = dialog.getByRole('button', { name: 'Передать', exact: true });
  await launch.press('Enter');
  await recipient.selectOption('anna-sokolova');
  await expect(confirm).toBeEnabled();
  await dialog.getByRole('button', { name: 'Не передавать' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(launch).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Кто видит ваши записи' })).toHaveCount(0);

  await launch.press('Enter');
  await expect(recipient.locator('option[value="anna-sokolova"]')).toHaveCount(1);
  await expect(recipient).toHaveValue('');
  await expect(confirm).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await recipient.selectOption('anna-sokolova');
  if (server) {
    let release!: () => void;
    let reached!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const requested = new Promise<void>(resolve => { reached = resolve; });
    await page.route(server + '/me/history-shares', async route => {
      if (route.request().method() === 'POST') { reached(); await wait; }
      await route.continue();
    });
    try {
      await confirm.press('Enter');
      await requested;
      await expect(dialog.getByRole('button', { name: 'Не передавать' })).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
    } finally { release(); }
  } else {
    await confirm.press('Enter');
  }
  const sharing = page.getByRole('region', { name: 'Кто видит ваши записи' });
  await expect(sharing).toContainText('Анна Соколова');
  await page.reload();
  await expect(sharing).toContainText('Анна Соколова');
  const revoke = sharing.getByRole('button', { name: 'Отозвать доступ' });
  await revoke.press('Enter');
  await expect(sharing).toHaveCount(0);
  await page.reload();
  await expect(sharing).toHaveCount(0);
});

test('Если список репетиторов не загрузился, его можно запросить снова без отправки записей', async ({ page, browser, baseURL }) => {
  test.skip(!server, 'Проверяем настоящий API с имитацией обрыва');
  await setup(page, browser, baseURL);
  let interrupted = false;
  await page.route(url => url.origin === server && url.pathname === '/tutors' && url.searchParams.get('limit') === '50', route => {
    if (interrupted) return route.continue();
    interrupted = true;
    return route.abort('failed');
  });
  const launch = page.getByRole('button', { name: 'Передать другому репетитору' });
  const dialog = page.getByRole('dialog', { name: 'Передать записи репетитору' });
  if (test.info().project.use.hasTouch) await launch.tap();
  else await launch.click();
  const retry = dialog.getByRole('button', { name: 'Повторить', exact: true });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Передать', exact: true })).toBeDisabled();
  await retry.press('Enter');
  await expect(dialog.getByLabel('Репетитор', { exact: true }).locator('option[value="anna-sokolova"]')).toHaveCount(1);
  await expect(dialog.getByLabel('Репетитор', { exact: true })).toBeFocused();
  await expectNoHorizontalScroll(page);
  await dialog.getByRole('button', { name: 'Не передавать' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Кто видит ваши записи' })).toHaveCount(0);
});
