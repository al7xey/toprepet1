import { expect, test } from '@playwright/test';
import type { Notification } from '../frontend/src/new-design/api/types';
import { ACCOUNTS, expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const role of ['student', 'tutor'] as const) {
  test(`Уведомления (${role}): обрыв, быстрый возврат до записи прочтения и повтор`, async ({ page, request, baseURL }, info) => {
    const local = /^http:\/\/127\.0\.0\.1:\d+$/;
    const api = process.env.E2E_API_URL;
    test.skip(process.env.E2E_NEW_PHASE !== 'notifications' || !local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только одноразовый Django с синтетическими аккаунтами и одним worker');
    const notes = api + '/me/notifications';
    const prefix = role === 'student' ? '/me' : '/tutor';
    const target = prefix + '/chats/c-1';
    const headers = { Origin: baseURL! };
    await login(page, role);
    // Each viewport creates its own notifications through the ordinary chat API.
    const peer = role === 'student' ? 'tutor' : 'student';
    expect((await request.post(api + '/auth/login', { headers, data: { email: ACCOUNTS[peer], password: 'demo' } })).ok()).toBe(true);
    const text = 'Уточните тему урока: ' + info.project.name;
    for (const message of [text, 'Уточните дату урока']) {
      expect((await page.request.post(api + '/conversations/c-1/read', { headers, data: {} })).ok()).toBe(true);
      expect((await request.post(api + '/conversations/c-1/messages', { headers, data: { text: message } })).status()).toBe(201);
    }
    const items: Notification[] = await (await page.request.get(notes)).json();
    const before = items.filter(item => !item.read).length;
    const current = items.find(item => !item.read && item.link === target && item.text.includes(text));
    expect(current).toBeDefined();

    // The persistent shell must not consume the screen's initial failed GET
    // in a second background read. Count real browser requests, not fixture API calls.
    let noticeGets = 0;
    page.on('request', request => { if (request.method() === 'GET' && request.url() === notes) noticeGets++; });
    await page.route(notes, route => route.abort('failed'), { times: 1 });
    await page.goto(prefix + '/notifications');
    const title = page.getByRole('heading', { name: 'Уведомления', exact: true });
    const row = page.locator(`a.mr-note-row[href="${target}"]`).filter({ hasText: text }).first();
    const dot = row.locator('.trk-note-dot');
    const badge = page.locator('.trk-app-hdr [aria-label="Уведомления"]');
    const all = page.getByRole('button', { name: 'Прочитать все', exact: true });
    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    await expect(retry).toBeVisible();
    expect(noticeGets).toBe(1);
    await retry.press('Enter');
    await expect(dot).toHaveCount(1);
    expect(noticeGets).toBe(2);
    await expect(title).toBeFocused();
    await expect(badge).toHaveAttribute('data-unread', String(before));
    await expectNoHorizontalScroll(page);
    expect((await all.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    const clipped = await page.locator('.mr-note-copy, .trk-pagehead h1').evaluateAll(nodes =>
      nodes.filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.textContent));
    expect(clipped).toEqual([]);

    let resume!: () => void;
    const suspended = new Promise<void>(resolve => { resume = resolve; });
    await page.route(notes + '/' + current!.id + '/read', async route => {
      await suspended;
      await route.continue();
    });
    try {
      await row.press('Enter');
      await expect(page).toHaveURL(new URL(target, baseURL).href);
      await expect(page.locator('.tg-main')).toContainText(text);
      await page.goBack();
      await expect(dot).toHaveCount(1);
      await expect(badge).toHaveAttribute('data-unread', String(before));
    } finally { resume(); }
    await expect(badge).toHaveAttribute('data-unread', String(before - 1));
    await expect(dot).toHaveCount(0);
    await page.reload();
    await expect(row).toBeVisible();
    await expect(dot).toHaveCount(0);
    await expect(badge).toHaveAttribute('data-unread', String(before - 1));

    await page.route(notes + '/read', route => route.abort('failed'), { times: 1 });
    await all.press('Enter');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(badge).toHaveAttribute('data-unread', String(before - 1));
    await expectNoHorizontalScroll(page);
    await all.press('Enter');
    await expect(all).toHaveCount(0);
    await expect(title).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.reload();
    await expect(row).toBeVisible();
    await expect(page.locator('.mr-note-row .trk-note-dot')).toHaveCount(0);
    await expect(badge).toHaveAttribute('data-unread', '0');
    await expectNoHorizontalScroll(page);
  });
}
