import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ACCOUNTS, expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const viewports = [
  { width: 320, height: 568 }, { width: 390, height: 844 },
  { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 },
];

for (const [index, viewport] of viewports.entries()) {
  test(`Управление данными: клавиатурный повтор и скачивание на ${viewport.width}px`, async ({ page, baseURL }, testInfo) => {
    const local = /^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(testInfo.project.name !== 'desktop' || !local.test(baseURL ?? '') || !local.test(process.env.E2E_API_URL ?? ''), 'Только синтетические данные локального Django');
    const role = index % 2 ? 'tutor' : 'student';
    const settings = role === 'tutor' ? '/tutor/account/settings' : '/me/account/settings';
    await page.setViewportSize(viewport);
    await login(page, role);
    const receiptUrl = process.env.E2E_API_URL + '/me/data/delete-request';
    let lookups = 0;
    await page.route(receiptUrl, route => ++lookups === 1 ? route.abort('failed') : route.continue());
    await page.goto(settings + '?section=privacy');
    const heading = page.getByRole('heading', { name: 'Управление данными', exact: true });
    const retry = page.getByRole('button', { name: 'Проверить ещё раз', exact: true });
    await expect(retry).toBeVisible();
    const [response] = await Promise.all([page.waitForResponse(receiptUrl), retry.press('Enter')]);
    expect(response.ok()).toBe(true);
    await expect(retry).toHaveCount(0);
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');
    // The contextual Back control follows the heading in the shared heading rail.
    await expect(page.getByRole('button', { name: 'Назад к настройкам' })).toBeFocused();
    await page.keyboard.press('Tab');
    const password = page.getByLabel('Текущий пароль', { exact: true });
    await expect(password).toBeFocused();
    const downloadButton = page.getByRole('button', { name: 'Скачать основные данные', exact: true });
    await expect(downloadButton).toBeDisabled();
    await password.fill('demo');
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.press('Enter')]);
    expect(download.suggestedFilename()).toBe('toprepet-account.json');
    const raw = await readFile(await download.path(), 'utf8');
    expect(raw).toContain(ACCOUNTS[role]);
    expect(raw).not.toContain('"password"');
    await expect(password).toHaveValue('');
    await expectNoHorizontalScroll(page);
    await page.reload();
    await expect(heading).toBeVisible();
    await expect(password).toHaveValue('');
    await expect(downloadButton).toBeDisabled();
    await expect(retry).toHaveCount(0);
    expect(lookups).toBe(3);
  });
}
