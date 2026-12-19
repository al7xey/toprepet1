import { expect, test } from '@playwright/test';
import { correctChoices, fillQuiz, remainder, scoreText } from './study-answers';

// Run against a local HTTP-mode frontend with VITE_API_URL set to a CLOSED loopback port.
// No intercepts, fixtures served in place of HTTP, accounts or real credentials.
const offlineApi = process.env.E2E_OFFLINE_API_URL;
test('без запущенного Django: с главной найти тест и получить процент без фиктивной записи в профиль', async ({ page, baseURL }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(baseURL ?? '') || !local.test(offlineApi ?? ''), 'Нужен локальный HTTP-фронтенд и отключённый API.');
  const failed: string[] = [];
  const writes: string[] = [];
  page.on('requestfailed', r => failed.push(r.url()));
  page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/study-results/')) writes.push(r.url()); });
  await page.goto('/');
  await page.getByRole('link', { name: /Разборы заданий/ }).first().click();
  await page.getByRole('searchbox', { name: 'Поиск тестов' }).fill('остаток от деления');
  await page.getByRole('link', { name: 'Остаток от деления', exact: true }).click();
  const { quiz } = remainder;
  const wrong = quiz[0].options.indexOf('4');
  expect(wrong).not.toBe(quiz[0].correct);
  expect(wrong).toBeGreaterThanOrEqual(0);
  await fillQuiz(page, quiz, correctChoices(quiz).map((choice, i) => i === 0 ? wrong : choice));
  const score = quiz.length - 1;
  const percent = Math.round(score * 100 / quiz.length) + '%';
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  await expect(page.getByText(percent, { exact: true })).toBeVisible();
  await expect(page.locator('[data-score-fraction]')).toHaveText(scoreText(score, quiz));
  await expect(page.getByRole('link', { name: 'Результаты в профиле' })).toHaveCount(0);
  expect(failed).toContain(offlineApi + '/learn');
  expect(writes).toEqual([]);
  await page.reload();
  await expect(page.getByText(percent, { exact: true })).toBeVisible();
});
