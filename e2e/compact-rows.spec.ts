import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

async function expectWordsIntact(label: Locator) {
  await expect(label).toBeVisible();
  await label.page().evaluate(() => document.fonts.ready.then(() => {}));
  const splitWords = await label.evaluate(element => {
    const node = element.firstChild;
    if (!(node instanceof Text)) throw new Error('В подписи нет текста.');
    return [...node.data.matchAll(/\S+/gu)].filter(match => {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      return new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => rect.top)).size > 1;
    }).map(match => match[0]);
  });
  expect(splitWords, await label.innerText()).toEqual([]);
}

for (const width of [320, 390]) {
  test(`подписи сводок сохраняют слова целиком, а запись доступна выше меню: ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 568 });
    await login(page, 'student');
    await page.goto('/book/ekaterina-morozova');
    const summary = page.locator('.trk-summary');
    await expectWordsIntact(summary.locator('.rowline > span', { hasText: /^Репетитор$/ }));
    await expectWordsIntact(summary.locator('.rowline > span', { hasText: /^Предмет$/ }));
    await expect(summary.getByText('Оплата напрямую репетитору.', { exact: false })).toBeVisible();
    // Trial click scrolls as needed and verifies the bottom nav does not intercept the actual action.
    await summary.getByRole('button', { name: 'Записаться', exact: true }).click({ trial: true });
    await expectNoHorizontalScroll(page);

    await logout(page);
    await login(page, 'tutor');
    await page.goto('/tutor/profile');
    const profile = page.locator('.trk-preview');
    await expectWordsIntact(profile.locator('.rowline > span', { hasText: /^Знакомство$/ }));
    await expectWordsIntact(profile.locator('.rowline > span', { hasText: /^Занятие, 60 минут$/ }));
    await expectNoHorizontalScroll(page);
  });
}
