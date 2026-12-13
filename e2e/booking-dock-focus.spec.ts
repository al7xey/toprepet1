import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('Клавиатура: нижнее меню не закрывает кнопку записи после Tab', async ({
  page,
  baseURL,
}) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(
    !local.test(baseURL ?? '') || (!!api && !local.test(api)),
    'Только локальная проверка',
  );
  if (!api) await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'student');
  await page.goto('/book/ekaterina-morozova?kind=regular');
  await page.locator('.trk-slots button.slot').first().click();
  await page.locator('.trk-summary details summary').press('Enter');
  await page.keyboard.press('Tab');
  const consent = page.getByRole('checkbox', { name: /Согласен/ });
  await expect(consent).toBeFocused();
  await page.keyboard.press('Tab');
  const submit = page.getByRole('button', { name: 'Записаться', exact: true });
  await expect(submit).toBeFocused();
  // Viewport intersection alone counts buttons painted behind a fixed dock.
  const geometry = await submit.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const dock = element.closest('.trk-app')?.querySelector('.trk-tabbar');
    const dockBox = dock?.getBoundingClientRect();
    const x = box.x + box.width / 2;
    return {
      height: box.height,
      visible: [box.top + 3, box.bottom - 3].every((y) =>
        element.contains(document.elementFromPoint(x, y)),
      ),
      gap: dockBox?.width ? dockBox.top - box.bottom : null,
    };
  });
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.visible).toBe(true);
  if (geometry.gap !== null) expect(geometry.gap).toBeGreaterThanOrEqual(8);
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Shift+Tab');
  await expect(consent).toBeFocused();
});
