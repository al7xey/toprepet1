import { expect, test, type Page } from '@playwright/test';
import type { ChatReport, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const apiOrigin = process.env.E2E_API_URL;
const admin: User = {
  id: 'a-paging',
  role: 'admin',
  name: 'Проверочный администратор',
  email: 'admin-paging@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};
const sample: ChatReport = {
  id: 'rep-test-first',
  reason: 'Проверочная жалоба с первой страницы',
  blocked: false,
  studentName: 'Проверочный ученик',
  tutorName: 'Проверочный репетитор',
  fromRole: 'student',
  createdAt: '2026-12-19T07:00:00Z',
  resolvedAt: null,
  assigneeName: admin.name,
  assignedToMe: true,
  outcome: null,
};

type Respond = (data?: unknown, status?: number) => Promise<void>;
async function apiFor(page: Page, handle: (url: URL, body: unknown, respond: Respond) => Promise<void>) {
  await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route) => {
    const headers = {
      'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    const respond: Respond = (json, status = 200) =>
      json === undefined ? route.fulfill({ status, headers }) : route.fulfill({ json, status, headers });
    if (route.request().method() === 'OPTIONS') return respond(undefined, 204);
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/me') return respond(admin);
    return handle(url, route.request().postDataJSON(), respond);
  });
}

test.describe('Очередь жалоб', () => {
  test.skip(!apiOrigin, 'Требуется HTTP-сборка; ответы подменены, реальные жалобы недоступны');

  test('Отображает отправленное решение и сохраняет переход дальше после последней жалобы страницы', async ({ page }) => {
    const next = { ...sample, id: 'rep-test-next', reason: 'Проверочная жалоба со следующей страницы' };
    let resolve!: () => void;
    const pending = new Promise<void>((ready) => { resolve = ready; });
    const decisions: unknown[] = [];
    let resolved = false;
    await apiFor(page, async (url, body, respond) => {
      if (url.pathname === '/admin/chat-reports') {
        return respond(url.searchParams.get('cursor') === 'test-next'
          ? { items: [next], nextCursor: null }
          : { items: resolved ? [] : [sample], nextCursor: 'test-next' });
      }
      if (url.pathname === '/admin/chat-reports/' + sample.id) {
        decisions.push(body);
        await pending;
        resolved = true;
        return respond({ ...sample, resolvedAt: sample.createdAt, outcome: 'not_confirmed' });
      }
      return respond([]);
    });

    await page.goto('/admin/chat-reports');
    const card = page.locator('.trk-card').filter({ hasText: sample.reason });
    const confirm = card.getByRole('button', { name: 'Подтвердить нарушение', exact: true });
    const reject = card.getByRole('button', { name: 'Не подтвердить', exact: true });
    const sent = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/admin/chat-reports/' + sample.id));
    await confirm.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(sample.id);
    await expect(dialog).toContainText('Подтвердить нарушение?');
    await dialog.getByRole('button', { name: 'Не сейчас' }).press('Enter');
    expect(decisions).toEqual([]);
    await reject.press('Enter');
    await expect(dialog).toContainText('Не подтверждать нарушение?');
    await dialog.getByRole('button', { name: 'Сохранить решение' }).press('Enter');
    try {
      await sent;
      await expect(reject).toHaveAttribute('aria-busy', 'true');
      await expect(reject).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
      await expect(confirm).not.toHaveAttribute('aria-busy', 'true');
      await expect(confirm).toBeDisabled();
    } finally { resolve(); }

    await expect(card).toHaveCount(0);
    await expect(page.getByText('На этой странице жалоб нет')).toBeVisible();
    const header = page.getByRole('heading', { name: 'Жалобы на чаты' });
    await expect(header).toBeFocused();
    await page.getByRole('button', { name: 'Следующие жалобы' }).press('Enter');
    await expect(page.getByText(next.reason)).toBeVisible();
    await expect(page).toHaveURL(/cursor=test-next/);
    await expect(header).toBeFocused();
    await page.getByRole('button', { name: 'В начало' }).press('Enter');
    await expect(page.getByText('На этой странице жалоб нет')).toBeVisible();
    await expect(header).toBeFocused();
    expect(decisions).toEqual([{ action: 'resolve', outcome: 'not_confirmed' }]);
    await expectNoHorizontalScroll(page);
  });

  test('После сброса номера фокус возвращается к поиску без потери вкладки', async ({ page }) => {
    await apiFor(page, async (url, _body, respond) => {
      if (url.pathname === '/admin/chat-reports') {
        return respond({ items: [], nextCursor: null });
      }
      return respond([]);
    });
    await page.goto('/admin/chat-reports?status=resolved');
    const search = page.getByRole('textbox', { name: 'Номер обращения' });
    await search.fill('test-number');
    await search.press('Enter');
    await expect(page.getByText('Жалоба с таким номером не найдена')).toBeVisible();
    await page.getByRole('button', { name: 'Сбросить поиск' }).press('Enter');
    await expect(page.getByRole('tab', { name: 'Рассмотренные' })).toHaveAttribute('aria-selected', 'true');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await search.fill('next-number');
    await search.press('Enter');
    await expect(page).toHaveURL(/id=next-number.*status=resolved/);
    await expectNoHorizontalScroll(page);
  });
});

test('Две стороны жалобы: имя связано с ролью, неизвестный заявитель не угадывается', async ({ page }) => {
  test.skip(!apiOrigin, 'Перехваченные HTTP-ответы');
  const people = { studentName: 'Антон', tutorName: 'Андрей' };
  const roles = ['student', 'tutor', null, 'student'] as const;
  const items = roles.map((fromRole, i) => ({ ...sample, ...people, studentName: i === 3 ? '' : people.studentName, id: 'rep-identity-' + i, fromRole }));
  await apiFor(page, (url, _body, respond) => respond(url.pathname === '/admin/chat-reports' ? { items, nextCursor: null } : []));
  await Promise.all([
    page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/admin/chat-reports' && response.url().startsWith(apiOrigin!)),
    page.goto('/admin/chat-reports'),
  ]);
  const rows = (index: number, label: string) => page.locator('.trk-card').filter({ has: page.getByText('rep-identity-' + index, { exact: true }) }).locator('.rowline').filter({ has: page.getByText(label, { exact: true }) });
  await expect(rows(0, 'От кого')).toContainText('Ученик: Антон');
  await expect(rows(1, 'От кого')).toContainText('Репетитор: Андрей');
  await expect(rows(1, 'Собеседник')).toContainText('Ученик: Антон');
  await expect(rows(2, 'От кого')).toContainText('Не указан');
  await expect(rows(2, 'Участники')).toContainText('Репетитор: Андрей');
  await expect(rows(3, 'От кого').locator('b')).toHaveText('Ученик');
  await expectNoHorizontalScroll(page);
});

test('Поиск номера возвращает к прежней странице очереди и не меняет внешнюю ссылку', async ({ page }) => {
  test.skip(!apiOrigin, 'Только синтетические HTTP-ответы');
  const later = { ...sample, id: 'later-page', reason: 'Жалоба на следующей странице' };
  const lookup = { ...sample, id: 'one-report', reason: 'Найденное обращение' };
  const exactRequests: URLSearchParams[] = [];
  await apiFor(page, async (url, _body, respond) => {
    if (url.pathname !== '/admin/chat-reports') return respond([]);
    if (url.searchParams.get('id')) {
      exactRequests.push(url.searchParams);
      return respond({items: [lookup], nextCursor:null});
    }
    const second = url.searchParams.get('cursor') === 'synthetic-next';
    return respond({ items:[second ? later : sample], nextCursor:second ? null : 'synthetic-next' });
  });
  await page.goto('/admin/chat-reports?status=resolved&cursor=synthetic-next');
  await expect(page.getByText(later.reason)).toBeVisible();
  const field = page.getByLabel('Номер обращения');
  await field.fill(lookup.id);
  await field.press('Enter');
  await expect(page.getByText(lookup.reason)).toBeVisible();
  const share = page.url();
  expect(new URL(share).searchParams.has('cursor')).toBe(false);
  await page.reload();
  await page.getByRole('button',{name:'Вернуться к результатам'}).click();
  await expect(page.getByText(later.reason)).toBeVisible();
  await expect(page.getByRole('tab',{name:'Рассмотренные'})).toHaveAttribute('aria-selected','true');
  await page.goto(share);
  await page.getByRole('button',{name:'Сбросить поиск'}).click();
  await expect(page.getByText(sample.reason)).toBeVisible();
  expect(exactRequests.length).toBeGreaterThan(0);
  expect(exactRequests.every(params => !params.has('cursor'))).toBe(true);
});

test('Если обращение взял коллега, показывается новый ответственный и решение не повторяется', async ({page}) => {
  test.skip(!apiOrigin, 'Только синтетические HTTP-ответы');
  let posts = 0;
  let ownerReads = 0;
  await apiFor(page, async (url, body, respond) => {
    if (url.pathname === '/admin/chat-reports/' + sample.id) {
      expect(body).toMatchObject({action:'assign'});
      posts++;
      return respond({message:'Жалобу уже взял другой сотрудник'},409);
    }
    if (url.pathname === '/admin/chat-reports') {
      if (posts) ownerReads++;
      return respond({items:[{...sample,assigneeName:posts ? 'Второй модератор' : null,assignedToMe:false}],nextCursor:null});
    }
    return respond([]);
  });
  await page.goto('/admin/chat-reports');
  const claim = page.getByRole('button',{name:'Взять в работу'});
  await claim.click();
  await expect(page.getByText('Второй модератор',{exact:true})).toBeVisible();
  await expect(page.getByText('В работе',{exact:true})).toBeVisible();
  await expect(claim).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Подтвердить нарушение'})).toHaveCount(0);
  expect(posts).toBe(1);
  expect(ownerReads).toBe(1);
});
