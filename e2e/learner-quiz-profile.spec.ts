import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import { fillQuiz, percentages, scoreText, wrongChoice, quizSubmit } from './study-answers';

const { quiz } = percentages;
const fullScore = `${quiz.length} из ${quiz.length}`;

test('ученик проверяет ответы из разбора и видит свой последний результат в профиле', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Войти', exact: true }).filter({ visible: true }).first().click();
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/me/);
  await page.locator('a[href="/learn"]:visible, a[href="/learn/"]:visible').first().click();
  const topic = page.locator('a[href*="/learn/math/percent"]').first();
  const title = (await topic.innerText()).trim();
  await topic.focus();
  await page.keyboard.press('Enter');
  const submitted: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/me/study-results/math/percent')) submitted.push(request.url());
  });
  await fillQuiz(page, quiz, quiz.map(wrongChoice));
  expect(submitted).toHaveLength(0);
  await quizSubmit(page).click();
  await expect(page.getByText(scoreText(0, quiz))).toBeVisible();
  await expect(page.getByRole('link', { name: 'Результаты в профиле' })).toBeVisible({ timeout: 5000 });
  expect(submitted).toHaveLength(process.env.E2E_API_URL ? 1 : 0);
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  const results = page.getByRole('region', { name: 'Результаты тестов' });
  await expect(results).toContainText(title.trim());
  await expect(results.getByText('0%', { exact: true })).toBeVisible();
  await expect(results).toContainText(`0 из ${quiz.length}`);
  await page.reload();
  await expect(results.getByText('0%', { exact: true })).toBeVisible();
  await expect(results).toContainText(`0 из ${quiz.length}`);
  await expectNoHorizontalScroll(page);

  const revisit = results.getByRole('link').filter({ has: page.getByText(title.trim(), { exact: true }) });
  await expect(revisit).toHaveAttribute('href', '/learn/math/percent');
  await revisit.click();
  await fillQuiz(page, quiz);
  await quizSubmit(page).click();
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  await expect(results).toContainText('100%');
  await expect(results).toContainText(fullScore);
  await expect(results.getByText(title.trim(), { exact: true })).toHaveCount(1);
});

test('недоступная запись результата оставляет оценку и позволяет сохранить её повторно', async ({ page }) => {
  test.skip(!process.env.E2E_API_URL, 'Проверяется сбой HTTP, не браузерное хранилище демо.');
  await page.goto('/login');
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/me/);
  await page.route('**/me/study-results/math/percent', (route) => route.abort(), { times: 1 });
  await page.goto('/learn/math/percent');
  await fillQuiz(page, quiz);
  await quizSubmit(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Результат не сохранён' })).toBeVisible();
  await expect(page.getByText(scoreText(quiz.length, quiz))).toBeVisible();
  await page.getByRole('button', { name: 'Сохранить результат' }).click();
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  await expect(page.getByRole('region', { name: 'Результаты тестов' })).toContainText(fullScore);
});

test('встроенная практика сохраняет результат на Django без опубликованной темы', async ({ page, baseURL }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const apiOrigin = process.env.E2E_API_URL;
  test.skip(process.env.E2E_BUNDLED_UNSEEDED !== '1' || !local.test(baseURL ?? '') || !local.test(apiOrigin ?? ''),
    'Нужен изолированный Django без seed_study_demo.');
  const ordinary = await page.request.get(apiOrigin + '/learn/math/percent');
  expect(ordinary.status()).toBe(404);

  await page.goto('/login');
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/me/);
  await page.goto('/learn/math/percent?practice=library');
  await fillQuiz(page, quiz);
  const response = page.waitForResponse(hit => hit.request().method() === 'POST'
    && hit.url() === apiOrigin + '/me/study-results/math/percent');
  await quizSubmit(page).click();
  const saved = await response;
  expect(saved.ok()).toBe(true);
  expect(await saved.json()).toMatchObject({ bundled: true, score: quiz.length, total: quiz.length });
  await page.getByRole('link', { name: 'Результаты в профиле' }).click();
  const results = page.getByRole('region', { name: 'Результаты тестов' });
  await expect(results).toContainText('100%');
  await page.reload();
  await expect(results).toContainText('100%');
  await expect(results.locator('li a').first()).toHaveAttribute('href', '/learn/math/percent?practice=library');
});

test('пустые результаты: «Выбрать тест» оформлен как кнопка и ведёт в разборы', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Локальная демонстрация с пустой историей');
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    state.studyResults = {};
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/me/account#study-results');
  const results = page.getByRole('region', { name: 'Результаты тестов' });
  const choose = results.getByRole('link', { name: 'Выбрать тест', exact: true });
  await expect(choose).toHaveClass(/\bbtn-line\b/);
  await expect(choose).toHaveCSS('text-decoration-line', 'none');
  await choose.click();
  await expect(page).toHaveURL(url => url.pathname.replace(/\/$/, '') === '/learn');
});
