import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;

test('возврат из обеих точек истории сохраняет путь к истории', async ({ browser, page, baseURL }, info) => {
  const api = process.env.E2E_API_URL;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR || !loopback.test(api ?? '') || !loopback.test(baseURL ?? ''), 'Только изолированный Django с синтетическими аккаунтами');
  // The actual teacher saves a record. Both independent history entry points
  // are exercised without mocking the history, lessons or their navigation.
  const teacher = await browser.newPage({ baseURL, viewport: page.viewportSize() });
  const result = 'Синтетический итог для возврата к истории';
  const homework = 'Синтетическое упражнение для перехода из сводки';
  try {
    await login(teacher, 'tutor');
    await teacher.goto('/tutor/lessons/l-4');
    await teacher.getByLabel('Что разобрали', { exact: true }).fill(result);
    await teacher.getByLabel('Следующее задание', { exact: true }).fill(homework);
    await teacher.getByRole('button', { name: /Сохранить итог|Обновить итог/ }).click();
    await expect(teacher.getByText('Итог занятия сохранён, ученик его увидит', { exact: true })).toBeVisible();
  } finally { await teacher.close(); }

  await login(page, 'student');
  await page.goto('/me/account');
  await page.getByRole('link', { name: 'История обучения', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/history\/?$/);
  for (const entry of [
    page.locator('.lh-record').filter({ hasText: result }).getByRole('link', { name: 'Открыть занятие', exact: true }),
    page.getByRole('region', { name: 'Сводка', exact: true }).getByRole('link', { name: new RegExp(homework) }),
  ]) {
    await entry.click();
    await expect(page).toHaveURL(/\/me\/lessons\/l-4\/?$/);
    const back = page.getByRole('link', { name: 'К истории обучения', exact: true });
    await expect(back).toHaveAttribute('href', '/me/history');
    await back.click();
    await expect(page).toHaveURL(/\/me\/history\/?$/);
    await expect(page.getByRole('heading', { name: 'История обучения', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Назад в профиль', exact: true })).toHaveAttribute('href', '/me/account');
    if (process.env.HISTORY_RETURN_CAPTURE && info.project.name === 'chromium') await page.screenshot({path: process.env.HISTORY_RETURN_CAPTURE,animations:'disabled'});
    await expectNoHorizontalScroll(page);
  }

  // Existing deep-link and notification paths keep their distinct return destinations.
  await page.goto('/me/lessons/l-4');
  const direct = page.getByRole('link', { name: 'Мои уроки', exact: true });
  await expect(direct).toHaveAttribute('href', '/me/lessons?scope=past');
  await page.goto('/me/notifications');
  await page.getByRole('link', { name: /Урок подтверждён/ }).click();
  const noteBack = page.getByRole('link', { name: 'К уведомлениям', exact: true });
  await expect(noteBack).toHaveAttribute('href', '/me/notifications');
  await noteBack.click();
  await expect(page).toHaveURL(/\/me\/notifications\/?$/);
});
