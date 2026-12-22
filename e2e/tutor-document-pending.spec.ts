import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Uses isolated demo documents');

const pdf = { name: 'diploma.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') };
const capture = process.env.TOPREPET_DOC_CAPTURE;

test.beforeEach(async ({ page }) => {
  await login(page, 'tutor');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const id = state.users.find((u: { id: string }) => u.id === state.sessionUserId).tutorId;
    state.documents[id] = [1, 2].map(n => ({
      id: 'doc-pending-' + n, title: 'Документ №' + n, revision: 1,
      status: 'rejected', rejectionReason: 'unreadable',
    }));
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/tutor/documents');
  await expect(page.getByText('Документ №2', { exact: true })).toBeVisible();
});

test('загрузка: название не меняется до ответа, ошибка не теряет его', async ({ page }) => {
  const title = page.getByRole('textbox', { name: 'Название документа (необязательно)' });
  const upload = page.locator('.trk-filepick').first().locator('input[type=file]');
  await title.fill('Документ о квалификации');
  await upload.setInputFiles({ ...pdf, name: 'wrong.txt', mimeType: 'text/plain' });
  const error = page.getByRole('alert').filter({ hasText: 'Подойдут PDF и изображения' });
  await expect(error).toBeVisible();
  await expect(title).toHaveValue('Документ о квалификации');
  if (capture) await page.screenshot({ path: capture + '-error.png' });
  await expect(error.locator('..')).toBeFocused();
  // Freeze only the demo delay for the actual upload. Page animations and
  // Playwright's timers remain real, so pending can be inspected deterministically.
  await page.evaluate(() => {
    const original = window.setTimeout.bind(window);
    Object.defineProperty(window, 'setTimeout', {
      configurable: true, writable: true,
      value: (handler: TimerHandler, ms?: number, ...args: unknown[]) => original(handler, ms === 600 ? 1700 : ms, ...args),
    });
  });
  await upload.setInputFiles(pdf);
  await expect(page.getByText('Загружаем…', { exact: true })).toHaveCount(1);
  if (capture) await page.screenshot({ path: capture + '-pending.png' });
  await expect(title).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Удалить документ' }).first()).toBeDisabled();
  await expect(page.getByText('Документ о квалификации', { exact: true })).toBeVisible();
  await expect(title).toBeEnabled();
  await expect(title).toHaveValue('');
  await expectNoHorizontalScroll(page);
});

test('замена: загрузку показывает только выбранный документ', async ({ page }) => {
  await page.evaluate(() => {
    const original = window.setTimeout.bind(window);
    Object.defineProperty(window, 'setTimeout', {
      configurable: true, writable: true,
      value: (handler: TimerHandler, ms?: number, ...args: unknown[]) => original(handler, ms === 220 ? 1700 : ms, ...args),
    });
  });
  const cards = [1, 2].map(n => page.locator('.trk-card').filter({ has: page.getByText('Документ №' + n, { exact: true }) }));
  await cards[0].locator('input[type=file]').setInputFiles(pdf);
  await expect(cards[0].getByText('Загружаем…', { exact: true })).toBeVisible();
  if (capture) await page.screenshot({ path: capture + '-replacement.png', fullPage: true });
  await expect(cards[1].getByText('Заменить документ', { exact: true })).toBeVisible();
  await expect(cards[1].locator('input[type=file]')).toBeDisabled();
  await expect(cards[0].getByRole('button', { name: 'Удалить документ' })).toBeDisabled();
  await expect(cards[0].getByText('Файл недоступен', { exact: true })).toBeVisible();
  await expect(cards[1].locator('input[type=file]')).toBeEnabled();
});
