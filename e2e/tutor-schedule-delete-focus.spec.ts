import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const viewports = [
  { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 },
  { width: 1024, height: 768 }, { width: 1440, height: 900 }, { width: 667, height: 375 },
];
for (const viewport of viewports) test.describe('Удаление расписания ' + viewport.width, () => {
  test.use({ viewport });
  test('после удаления интервала следующее действие остаётся внутри текущего дня', async ({ page, baseURL }) => {
    test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.E2E_API_URL ?? ''), 'Только изолированный Django с тестовым аккаунтом');
    await page.goto('/');
    await expect(page.locator('header .logo').first()).toBeVisible();
    const logIn = page.getByRole('link', { name: 'Войти', exact: true }).first();
    if (!(await logIn.isVisible())) await page.getByRole('button', { name: 'Открыть меню' }).click();
    await page.locator('a[href="/login"]:visible').first().press('Enter');
    await page.getByLabel('Почта', { exact: true }).fill('ekaterina@toprepet.ru');
    await page.getByLabel('Пароль', { exact: true }).fill('demo');
    await page.getByRole('main').getByRole('button', { name: 'Войти', exact: true }).click();
    await page.getByRole('link', { name: 'Расписание', exact: true }).first().click();
    await page.getByRole('tab', { name: 'Неделя' }).click();
    const day = page.locator('.trk-weekday').first();
    const add = day.getByRole('button', { name: /^Добавить время: \d{2}:\d{2}–\d{2}:\d{2}$/ });
    const remove = day.getByRole('button', { name: /убрать интервал/ });
    await expect(add).toBeVisible();
    if (!await remove.count()) await add.click();
    await expect(remove.first()).toBeVisible();
    while (await remove.count() > 0) await remove.last().press('Enter');
    await expect(remove).toHaveCount(0);
    if (process.env.SCHEDULE_CAPTURE) await page.screenshot({ path: test.info().outputPath('week.png'), animations: 'disabled' });
    await expect(add).toBeFocused();
    await expect.poll(() => add.evaluate(el => {
      const r = el.getBoundingClientRect();
      // WPE reports a layout-pixel DOMRect under the 112% desktop zoom;
      // elementFromPoint still expects visual viewport coordinates.
      const z=Number.parseFloat(getComputedStyle(document.documentElement).zoom)||1;
      const measured=r.width/((el as HTMLElement).offsetWidth||r.width);
      const scale=Math.abs(measured-1)<Math.abs(measured-z)?z:1;
      return el.contains(document.elementFromPoint((r.x + r.width / 2)*scale, (r.y + r.height / 2)*scale));
    })).toBe(true);
    await add.press('Enter');
    await expect(remove).toHaveCount(1);
    await page.getByRole('tab', { name: 'Даты' }).click();
    await page.locator('.trk-month-day.today').click();
    await page.getByRole('button', { name: 'Заменить часы', exact: true }).click();
    const windows = page.locator('.trk-day-windows');
    const before = await windows.locator('.trk-window').count();
    await windows.getByRole('button', { name: /^Добавить окошко: \d{2}:\d{2}–\d{2}:\d{2}$/ }).click();
    await windows.getByRole('button', { name: /Убрать окошко/ }).last().press('Enter');
    await expect(windows.locator('.trk-window')).toHaveCount(before);
    await expect(windows.getByRole('combobox', { name: 'С', exact: true }).last()).toBeFocused();
    await expectNoHorizontalScroll(page);
  });
});
