import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const [label, search] of [['без номера', ''], ['с устаревшим номером', '?lesson=unavailable-check-2026']]) {
  test(`результат записи ${label}: понятный путь в список уроков`, async ({ page, baseURL }, info) => {
    test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только синтетические записи локального демо');
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
    await login(page, 'student');
    await page.goto('/book/ekaterina-morozova/done' + search);
    const workspace = page.getByRole('main');
    await expect(workspace).toBeVisible();
    if (search) await expect(workspace.getByRole('alert')).toBeVisible();
    if (process.env.TOPREPET_BOOK_RESULT_PROOF) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${process.env.TOPREPET_BOOK_RESULT_PROOF}-${search ? 'invalid' : 'missing'}-${info.project.name}.png`, animations: 'disabled' });
    }
    await expect(workspace.getByRole('heading', { name: 'Запись не найдена', exact: true })).toBeVisible();
    await expect(workspace.getByRole('heading', { level: 1 })).toHaveCount(1);
    const fallback = workspace.getByRole('alert');
    await expect(fallback).toContainText('Актуальные записи доступны в списке уроков.');
    await expect(workspace.getByRole('heading', { name: 'Запись подтверждена' })).toHaveCount(0);
    const lessons = fallback.getByRole('link', { name: 'К моим урокам', exact: true });
    await lessons.press('Enter');
    await expect(page).toHaveURL(/\/me\/lessons\/?$/);
    await expectNoHorizontalScroll(page);
  });
}

test('действующий результат записи сохраняет подтверждение и действия', async ({ page, baseURL }) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только синтетические записи локального демо');
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
  await login(page, 'student');
  await page.goto('/book/ekaterina-morozova/done?lesson=l-1');
  const workspace = page.getByRole('main');
  await expect(workspace.getByRole('heading', { name: 'Что дальше', exact: true })).toHaveCount(0);
  await expect(workspace.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible();
  await expect(workspace.getByRole('alert')).toHaveCount(0);
  await expect(workspace.getByRole('link', { name: 'Открыть запись' })).toHaveAttribute('href', '/me/lessons/l-1');
  await expect(workspace.getByRole('link', { name: 'Открыть чат' })).toBeEnabled();
  await expectNoHorizontalScroll(page);
});
