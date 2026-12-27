import { expect, type Page } from '@playwright/test';

/** A public assistant entry intentionally opens the cabinet overview first. */
export async function expandAssistantOverview(page: Page) {
  await expect(page).toHaveURL(/\/me\/assistant\/?$/);
  const compact = page.getByRole('region', { name: 'Компактный чат' });
  await expect(compact).toBeVisible();
  await expect(compact.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' })).toBeVisible();
  if ((page.viewportSize()?.width ?? 1440) <= 760) {
    const dock = page.locator('nav.trk-tabbar');
    await expect(dock).toBeVisible();
    await expect(dock.getByRole('link')).toHaveCount(5);
    await expect(dock.locator('a[aria-current="page"]')).toHaveAttribute('href', '/me/assistant');
  }
  await compact.getByRole('link', { name: 'Развернуть чат', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/chats\/assistant\/?$/);
  await expect(page.getByRole('region', { name: 'Рабочее пространство ИИ-помощника' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' })).toBeVisible();
}
