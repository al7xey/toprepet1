import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') {
  test.use({ browserName: 'webkit' });
}

const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];

for (const viewport of viewports) {
  test(`История помощника: фокус при отмене удаления на ${viewport.width}px`, async ({
    page,
    baseURL,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop' ||
        (Boolean(process.env.E2E_API_URL) &&
          !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.E2E_API_URL ?? '')) ||
        !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),
      'Изолированный локальный помощник с синтетическими разговорами',
    );
    await page.setViewportSize(viewport);
    await login(page, 'student');
    await page.goto('/me/chats/assistant');
    const trigger = page.getByRole('button', {
      name: 'История разговоров с ИИ-помощником',
    });
    await expect(trigger).toBeEnabled();
    await trigger.focus();
    await trigger.press('Enter');
    const remove = page.getByRole('button', {
      name: 'Удалить текущий разговор',
    });
    await expect(remove).toBeVisible();
    await remove.focus();
    await remove.press('Enter');

    const confirm = page.getByRole('dialog', { name: 'Удалить разговор?' });
    const cancel = confirm.getByRole('button', { name: 'Отмена', exact: true });
    const snapshot = process.env.TR_QA_HISTORY_SHOT;
    if (snapshot && viewport.width === 390)
      await confirm.screenshot({ path: snapshot });
    await expect(cancel).toBeFocused({ timeout: 2000 });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await cancel.press('Enter');

    const history = page.getByRole(viewport.width >= 1100 ? 'complementary' : 'dialog', { name: 'История ИИ-помощника' });
    await expect(history).toBeVisible();
    await expect(remove).toBeFocused();
    await expectNoHorizontalScroll(page);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();

    await page.reload();
    await trigger.click();
    await expect(remove).toBeVisible();
  });
}

test('После удаления неактивного разговора фокус переходит на «Новый разговор»', async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop' ||
      Boolean(process.env.E2E_API_URL) ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),
    'Удаляем разговор только в изолированном демо',
  );
  await page.setViewportSize(viewports[1]);
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const trigger = page.getByRole('button', {
    name: 'История разговоров с ИИ-помощником',
  });
  await trigger.click();
  const next = page.getByRole('button', {
    name: 'Новый разговор',
    exact: true,
  });
  await next.click();
  await expect(trigger).toBeEnabled();
  await trigger.click();
  const older = page.getByRole('button', { name: /^Удалить: / }).first();
  await older.focus();
  await older.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Удалить разговор?' });
  await confirm
    .getByRole('button', { name: 'Удалить разговор', exact: true })
    .click();
  await expect(next).toBeFocused();
  await expect(next).toBeInViewport({ ratio: 1 });
});
