import { expect, test } from '@playwright/test';
import { builtInTopic, chooseAnswer, correctChoices, expectQuizStep, fillQuiz, quizSkip, quizReview, quizSubmit, remainder, scoreText } from './study-answers';

test('гость с главной проходит тест по информатике и получает разбор ошибок', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Разборы заданий/ }).first().click();
  await page.getByLabel('Предмет', { exact: true }).selectOption('Информатика');
  await page.getByRole('link', { name: 'Остаток от деления', exact: true }).click();
  const article = page.getByRole('article');
  await expect(article).toContainText('Три полных стола');
  await expect(article).not.toContainText(/демо|не проверен преподавателем/i);
  await expect(article).not.toContainText('Автор:');
  const { quiz } = remainder;
  const firstAnswers = ['4', 'n % 7 == 0', '1'];
  const answers = correctChoices(quiz).map((choice, i) => i >= firstAnswers.length
    ? choice : quiz[i].options.indexOf(firstAnswers[i]));
  await fillQuiz(page, quiz, answers.slice(0, -1));
  await expect(quizSubmit(page)).toBeDisabled();
  await chooseAnswer(page, quiz[quiz.length - 1], answers[answers.length - 1]);
  await quizSubmit(page).click();
  await expect(page.getByText(scoreText(quiz.length - 1, quiz))).toBeVisible();
  await quizReview(page).click();
  await expect(page.getByText(/Правильный ответ: 3\./)).toBeVisible();
  await expect(page.getByText(/^Верно!/)).toHaveCount(quiz.length - 1);
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await expect(page.locator('input:checked')).toHaveCount(0);
  await expectQuizStep(page, quiz, 0);
  await expect(quizSkip(page)).toBeVisible();
  await expect(quizSubmit(page)).toHaveCount(0);
});

test('четыре тематических теста доступны из библиотеки и проверяют предметные ответы', async ({ page }) => {
  const cases = [
    { topic: builtInTopic('math', 'recipe-ratio'), anchors: ['480 г', '300 мл', 'На 2/3'] },
    { topic: builtInTopic('cs', 'bitmap-size'), anchors: ['1 000', '3 бита', '128'] },
    { topic: builtInTopic('physics', 'speed-units'), anchors: ['20 м/с', '28,8 км/ч', '60 м'] },
    { topic: builtInTopic('english', 'present-continuous'), anchors: ['are', 'Are you listening to me?', 'The cat is not sleeping now.'] },
  ];
  await page.goto('/');
  await page.getByRole('link', { name: /Разборы заданий/ }).first().click();
  for (const { topic: { subject, title, quiz }, anchors } of cases) {
    await page.getByLabel('Предмет', { exact: true }).selectOption(subject);
    await page.getByRole('link', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    expect(quiz.slice(0, anchors.length).map(question => question.options[question.correct])).toEqual(anchors);
    await fillQuiz(page, quiz);
    await quizSubmit(page).click();
    await expect(page.getByText(scoreText(quiz.length, quiz))).toBeVisible();
    await quizReview(page).click();
    await expect(page.getByText(/^Верно!/)).toHaveCount(quiz.length);
    await page.getByRole('link', { name: 'Все темы', exact: true }).click();
  }
});
