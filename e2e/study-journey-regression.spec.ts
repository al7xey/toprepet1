import { expect, test } from '@playwright/test';
import { login } from './helpers';
import { builtInTopic, chooseAnswer, expectQuizStep, expectUngradedQuiz, fillQuiz, percentages, quizNext, quizScore, quizSubmit, scoreText, wrongChoice } from './study-answers';

const progressPath = '/learn/math/percent/';
const profileLink = 'Результаты в профиле';
const profileHeading = 'Результаты тестов';

// The full suite uses isolated browser contexts. Account writes in these
// scenarios must also be isolated from fixtures shared by the real-API suite.
test.describe('учебный путь со своим браузерным профилем', () => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Отдельное хранилище демо для каждого прогона.');

  test('сданная попытка того же ученика после обновления не требует повторного сохранения', async ({ page }) => {
    await login(page, 'student');
    await page.goto(progressPath);
    await fillQuiz(page, percentages.quiz);
    await quizSubmit(page).click();
    await expect(page.getByRole('link', { name: profileLink, exact: true })).toBeVisible();
    await page.reload();
    await expect(quizScore(page)).toHaveText(scoreText(percentages.quiz.length, percentages.quiz));
    await expect(page.getByRole('button', { name: 'Сохранить результат', exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: profileLink, exact: true }).click();
    await expect(page.getByRole('heading', { name: profileHeading, exact: true })).toBeFocused();
    const results = page.getByRole('region', { name: profileHeading, exact: true });
    await expect(results.getByRole('listitem')).toHaveCount(1);
    await expect(results.getByText('100%', { exact: true })).toBeVisible();
  });

  test('после выхода браузерное «Назад» не показывает гостю чужую сданную попытку', async ({ page }) => {
    await login(page, 'student');
    await page.goto(progressPath);
    await fillQuiz(page, percentages.quiz);
    await quizSubmit(page).click();
    await page.getByRole('link', { name: profileLink, exact: true }).click();
    await page.getByRole('link', { name: 'Настройки', exact: true }).click();
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goBack(); // Профиль теперь ведёт на вход.
    await page.goBack(); // Прежняя запись истории теста.
    await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
    await expectQuizStep(page, percentages.quiz, 0);
    await expectUngradedQuiz(page);
    await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
    await expect(page.getByRole('link', { name: profileLink, exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Войти', exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

  test('четыре сдачи через интерфейс заполняют профиль, «Показать ещё» добавляет только старый результат', async ({ page }) => {
    const topics = [percentages, builtInTopic('cs', 'remainder'), builtInTopic('physics', 'speed-units'), builtInTopic('english', 'present-continuous')];
    await login(page, 'student');
    for (const [index, topic] of topics.entries()) {
      await page.goto(`/learn/${topic.subjectKey}/${topic.slug}/`);
      await fillQuiz(page, topic.quiz, topic.quiz.map((question, i) => i < index ? wrongChoice(question) : question.correct));
      await quizSubmit(page).click();
      await expect(page.getByRole('link', { name: profileLink, exact: true })).toBeVisible();
    }
    await page.getByRole('link', { name: profileLink, exact: true }).click();
    const region = page.getByRole('region', { name: profileHeading, exact: true });
    const rows = region.getByRole('listitem');
    const newest = [...topics].reverse();
    await expect(rows).toHaveCount(3);
    await expect(rows.getByRole('strong')).toHaveText(newest.slice(0, 3).map((topic) => topic.title));
    const more = region.getByRole('button', { name: 'Показать ещё', exact: true });
    await more.click();
    await expect(rows).toHaveCount(4);
    await expect(rows.getByRole('strong')).toHaveText(newest.map((topic) => topic.title));
    for (const [index, { quiz }] of newest.entries()) {
      const pct = Math.round((quiz.length - (topics.length - 1 - index)) * 100 / quiz.length);
      await expect(rows.nth(index).getByText(`${pct}%`, { exact: true })).toBeVisible();
    }
    await expect(more).toHaveCount(0);
  });
});

test('запрет сохранения истории не мешает пройти новый тест и сдать его локально', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.history.replaceState.bind(window.history);
    window.history.replaceState = (state, unused, url) => {
      if (state?.studyAttempt) throw new DOMException('History write blocked in this context', 'SecurityError');
      return original(state, unused, url);
    };
  });
  await page.goto(progressPath + '?practice=library');
  const { quiz } = percentages;
  await chooseAnswer(page, quiz[0], quiz[0].correct);
  await quizNext(page).click();
  await expectQuizStep(page, quiz, 1);
  expect(await page.evaluate(() => window.history.state?.studyAttempt)).toBeUndefined();
  await page.reload();
  await expectQuizStep(page, quiz, 0);
  await expect(page.locator('.p-study-practice input:checked')).toHaveCount(0);
  await fillQuiz(page, quiz);
  await quizSubmit(page).click();
  await expect(quizScore(page)).toHaveText(scoreText(quiz.length, quiz));
  await expect(page.getByRole('link', { name: profileLink, exact: true })).toHaveCount(0);
});

test('временный сбой опубликованного разбора можно повторить, а снятый с публикации не заменяется встроенным', async ({ page, baseURL }) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api || !local.test(api) || !local.test(baseURL ?? ''), 'Проверяется только локальный HTTP-режим.');
  const published = {
    subject: 'Математика', subjectKey: 'math', slug: 'review-only', title: 'Отдельный материал преподавателя',
    body: 'Материал доступен только на сервере.', author: 'Тестовый автор', authorId: null, related: [],
    quiz: [{ prompt: 'Сколько будет два плюс два?', options: ['3', '4', '5'], correct: 1, explanation: 'Два и ещё два дают четыре.' }],
  };
  let requests = 0;
  const cors = { 'access-control-allow-origin': '*' };
  await page.route(api + '/learn/math/review-only', (route) => ++requests === 1
    ? route.fulfill({ status: 503, headers: cors })
    : route.fulfill({ headers: cors, json: published }));
  await page.goto('/learn/math/review-only/');
  await expect(page.getByText('Не удалось загрузить разбор.')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByRole('article')).toContainText(published.body);
  await expect(page.getByRole('group', { name: published.quiz[0].prompt, exact: true })).toBeVisible();
  expect(requests).toBe(2);

  await page.route(api + '/learn/math/percent', (route) => route.fulfill({ status: 404, headers: cors }));
  await page.goto(progressPath);
  await expect(page.getByRole('heading', { name: 'Разбор не найден', exact: true })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0);
  await page.goto(progressPath + '?practice=library');
  await expectQuizStep(page, percentages.quiz, 0);
});
