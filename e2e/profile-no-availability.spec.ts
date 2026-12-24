import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`Анкета без свободного времени · ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: viewport.width < 761, isMobile: viewport.width < 761 });
    test('показывает период проверки и позволяет написать без выбора времени', async ({ page, baseURL }, info) => {
      test.skip(info.project.name !== 'desktop' || !!process.env.E2E_API_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Изолированное локальное демо');
      await login(page, 'student');
      await page.evaluate(() => {
        const key = 'toprepet-mock-v5';
        const state = JSON.parse(localStorage.getItem(key)!);
        state.weeks['anna-sokolova'] = { days: [] };
        state.exceptions['anna-sokolova'] = [];
        localStorage.setItem(key, JSON.stringify(state));
      });
      await page.goto('/teachers/anna-sokolova');
      const contact = page.getByRole('complementary', { name: 'Связь с преподавателем' });
      await expect(contact.getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
      await expect(contact.getByRole('status')).toHaveText('Нет свободного времени на ближайшие 14 дней. Напишите преподавателю, чтобы договориться.');
      await expect(contact.getByRole('button', { name: 'Расписание', exact: true })).toHaveCount(0);
      await expect(contact.getByRole('link', { name: 'Записаться на урок', exact: true })).toHaveCount(0);
      await expectNoHorizontalScroll(page);
      if (process.env.UX_CAPTURE_PROFILE_AFTER) {
        await contact.scrollIntoViewIfNeeded();
        await page.screenshot({ path: process.env.UX_CAPTURE_PROFILE_AFTER + '/empty-profile-after-' + viewport.width + '.png' });
      }
      await contact.getByRole('button', { name: 'Написать', exact: true }).click();
      await expect(page).toHaveURL(/\/me\/chats\/(?:new|[^/?]+)/);
      await expect(page.getByText('Анна Соколова', { exact: true }).first()).toBeVisible();
    });
  });
}

// This case is opt-in: only a disposable Django fixture with the named
// teacher's weekly schedule emptied by the test operator may run it.
test('ошибка сети не считается пустым расписанием; повтор получает реальное пустое расписание', async ({ page, baseURL }, info) => {
  const api = process.env.E2E_API_URL ?? '';
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(info.project.name !== 'desktop' || process.env.E2E_PROFILE_EMPTY_HTTP !== '1' || !local.test(api) || !local.test(baseURL ?? ''), 'Изолированный Django со специально подготовленным расписанием');
  await login(page, 'student');
  let outage = true;
  await page.route(url => url.origin === api && url.pathname === '/tutors/anna-sokolova/slots', async route => {
    if (!outage) return route.continue();
    return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': baseURL!, 'Access-Control-Allow-Credentials': 'true' }, json: { message: 'Расписание временно недоступно.' } });
  });
  await page.goto('/teachers/anna-sokolova');
  const contact = page.getByRole('complementary', { name: 'Связь с преподавателем' });
  const note = contact.getByRole('status');
  await expect(contact.getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
  await expect(contact.getByRole('alert')).toBeVisible();
  await expect(note).toHaveCount(0);
  outage = false;
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(api + '/tutors/anna-sokolova/slots?') && r.status() === 200),
    contact.getByRole('button', { name: 'Повторить', exact: true }).click(),
  ]);
  expect(await response.json()).toEqual([]);
  await expect(note).toContainText('Нет свободного времени на ближайшие 14 дней.');
  await expect(contact.getByRole('alert')).toHaveCount(0);
  await expect(contact.getByRole('link', { name: 'Записаться на урок', exact: true })).toHaveCount(0);
  await contact.getByRole('button', { name: 'Написать', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/chats\/(?:new|[^/?]+)/);
  await expect(page.getByText('Анна Соколова', { exact: true }).first()).toBeVisible();
});
