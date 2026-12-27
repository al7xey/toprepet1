import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const http = Boolean(process.env.E2E_API_URL);
test.beforeEach(({ baseURL }) => {
  if (http) {
    const local = (url?: string) => !!url && new URL(url).hostname === '127.0.0.1';
    test.skip(process.env.E2E_CHAT_LONG_NAME !== '1' || !local(process.env.E2E_API_URL) || !local(baseURL),
      'HTTP-сценарий требует отдельной локальной БД с синтетическим длинным именем');
  }
});

const longName = 'Александра-Екатерина Константинопольская Александровна';
for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 360 }, { width: 1440, height: 900 }]) {
  test(`Полное имя собеседника не перекрывает кнопки и сообщения · ${size.width}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Размер задаётся сценарием');
    await page.setViewportSize(size);
    await login(page, 'student');
    await page.goto('/me/chats/c-1');
    await expect(page.locator('.tg-head-text b')).toBeVisible();
    if (!http) await page.evaluate(name => {
      const key = 'toprepet-mock-v5';
      const state = JSON.parse(localStorage.getItem(key)!);
      state.conversations.find((chat: { id: string }) => chat.id === 'c-1').peerName = name;
      localStorage.setItem(key, JSON.stringify(state));
    }, longName);
    if (!http) await page.reload();
    const header = page.locator('.tg-head.tg-head-reports');
    const name = header.locator('.tg-head-text b');
    await expect(name).toHaveText(longName);
    await page.evaluate(() => document.fonts.ready);
    const geometry = await header.evaluate(el => {
      const element = (selector: string) => el.querySelector<HTMLElement>(selector)!;
      const box = (selector: string) => element(selector).getBoundingClientRect();
      const back = box('.tg-back');
      const flag = box('.tg-flag');
      const text = box('.tg-head-text b');
      const identity = box('.tg-identity');
      const thread = document.querySelector('.tg-thread')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element('.tg-head-text b'));
      const lines = Array.from(range.getClientRects());
      return {
        headerHeight: el.getBoundingClientRect().height,
        noOverlap: back.right <= identity.left + 1 && identity.right <= flag.left + 1,
        fullText: element('.tg-head-text b').scrollHeight <= element('.tg-head-text b').clientHeight + 1
          && lines.every(line => line.left >= text.left - 2 && line.right <= text.right + 2),
        logVisible: thread.top >= el.getBoundingClientRect().bottom - 1 && thread.height > 40,
        targets: [back.width, back.height, flag.width, flag.height],
      };
    });
    expect(geometry.noOverlap).toBe(true);
    expect(geometry.fullText).toBe(true);
    expect(geometry.logVisible).toBe(true);
    for (const target of geometry.targets) expect(target).toBeGreaterThanOrEqual(43.9); // WebKit rounds fractional desktop scaling.
    if (size.width === 320) {
      expect(geometry.headerHeight).toBeLessThanOrEqual(112);
      const surnameLineCount = await name.evaluate(el => {
        const range = document.createRange();
        const text = el.firstChild!;
        const surname = 'Константинопольская';
        const index = text.textContent!.indexOf(surname);
        range.setStart(text, index);
        range.setEnd(text, index + surname.length);
        return range.getClientRects().length;
      });
      expect(surnameLineCount).toBe(1);
    }
    await expectNoHorizontalScroll(page);
    if (size.width === 1440) {
      await expect(page.getByPlaceholder('Поиск диалогов')).toBeVisible();
      const row = page.locator('.tg-row').first();
      const nameAndDate = await row.evaluate(el => {
        const name = el.querySelector('.tg-person-name')!.getBoundingClientRect();
        const date = el.querySelector('.tg-row-time')!.getBoundingClientRect();
        return name.bottom <= date.top + 1 && name.right >= date.right - 1;
      });
      expect(nameAndDate).toBe(true);
      const surnameLineCount = await row.locator('.tg-person-name').evaluate(el => {
        const text = el.firstChild!;
        const surname = 'Константинопольская';
        const index = text.textContent!.indexOf(surname);
        const range = document.createRange();
        range.setStart(text,index);
        range.setEnd(text,index+surname.length);
        return range.getClientRects().length;
      });
      expect(surnameLineCount).toBe(1);
    }
    if (process.env.E2E_HEADER_EVIDENCE && [320, 1440].includes(size.width)) {
      await page.screenshot({ path: `${process.env.E2E_HEADER_EVIDENCE}/${size.width === 320 ? 'chat-header-after-320' : 'chat-list-after-1440'}.png` });
    }
    await header.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await header.locator('.tg-back').click();
    await expect(page).toHaveURL(/\/me\/chats\/?$/);
    if (size.width === 1440) {
      // The URL updates before the HTTP-backed list replaces the open thread.
      await expect(page.locator('.tg.open')).toHaveCount(0);
      await expect(page.locator('.tg-row')).toHaveCount(2);
      await page.getByPlaceholder('Поиск диалогов').fill('Константинопольская');
      await expect(page.locator('.tg-row')).toHaveCount(1);
      await expect(page.locator('.tg-person-name')).toHaveText(longName);
    }
  });
}
