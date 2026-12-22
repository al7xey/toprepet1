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

test('сбой чтения доступа не скрывается и повтор не отправляет записи заново', async ({page}) => {
  test.skip(!server, 'Проверяем сбой и восстановление чтения локального HTTP API');
  await login(page, 'student');
  let reads = 0, writes = 0;
  await page.route(server + '/me/history-shares', async route => {
    if (route.request().method() !== 'GET') { writes++; await route.abort(); return; }
    if (++reads === 1) { await route.abort(); return; }
    await route.fulfill({ json:[{ id:'demo-grant', tutorId:'anna-sokolova', tutorName:'Анна Соколова', tutorPhoto:'', recordIds:['demo-record'], createdAt:'2026-01-01T10:00:00Z' }] });
  });
  await page.goto('/me/history');
  const sharing = page.getByRole('region', {name:'Кто видит ваши записи'});
  await expect(sharing.getByRole('alert')).toContainText('Уже выданный доступ не изменился');
  await sharing.getByRole('button', {name:'Повторить'}).click();
  await expect(sharing).toContainText('Анна Соколова');
  await expect(sharing.getByRole('button', {name:'Отозвать доступ'})).toBeVisible();
  expect(writes).toBe(0);
});

test('перед передачей видны записи обоих предметов, даже после смены фильтра', async ({page}) => {
  test.skip(!server, 'Проверяем только изолированные учебные записи');
  await login(page, 'student');
  const subjects = ['Алгебра','Физика'];
  const records = subjects.map((subject, i) => ({id:'demo-record-'+i, lessonId:'demo-lesson-'+i, subject,
    lessonStart:'2026-12-'+(10+i)+'T09:00:00Z', tutorId:'anna-sokolova', tutorName:'Анна Соколова',
    covered:'Пример занятия', difficulties:'', nextTask:'', taskStatus:'none'}));
  await page.route(url => url.origin === new URL(server!).origin && url.pathname.endsWith('/learning-history'), async route => {
    const subject = new URL(route.request().url()).searchParams.get('subject');
    await route.fulfill({ json:{subjects,items:records.filter(record => !subject || record.subject === subject)} });
  });
  let writes = 0;
  await page.route(server + '/me/history-shares', async route => {
    if (route.request().method() !== 'GET') writes++;
    await route.fulfill({ json:[] });
  });
  await page.goto('/me/history');
  await page.locator('.lh-record').filter({hasText:'Алгебра'}).getByRole('checkbox').check();
  await page.getByText('Физика',{exact:true}).first().click();
  await page.locator('.lh-record').filter({hasText:'Физика'}).getByRole('checkbox').check();
  await page.getByRole('button',{name:'Передать другому репетитору'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Выбранные записи (2)',{exact:true}).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  for (const [i,subject] of subjects.entries()) {
    await expect(dialog.getByRole('listitem').nth(i)).toContainText(subject);
    await expect(dialog.getByRole('listitem').nth(i).locator('time')).toHaveAttribute('datetime',records[i].lessonStart);
  }
  await dialog.getByRole('button',{name:'Не передавать'}).click();
  expect(writes).toBe(0);
});
