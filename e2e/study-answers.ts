import { expect, type Page } from '@playwright/test';
import studyBank from '../backend/learning/fixtures/study_examples.json' with { type: 'json' };

export function builtInTopic(subjectKey: string, slug: string) {
  const topic = studyBank.find((item) => item.subjectKey === subjectKey && item.slug === slug);
  if (!topic) throw new Error(`Missing quiz in study bank: ${subjectKey}/${slug}`);
  return topic;
}

export const percentages = builtInTopic('math', 'percent');
export const remainder = builtInTopic('cs', 'remainder');

type Quiz = ReturnType<typeof builtInTopic>['quiz'];
export const quizSubmit = (page: Page) => page.getByRole('button', { name: 'Сдать тест', exact: true });
export const quizNext = (page: Page) => page.getByRole('button', { name: 'Далее', exact: true });
export const quizSkip = (page: Page) => page.getByRole('button', { name: 'Пропустить', exact: true });
export const quizBack = (page: Page) => page.getByRole('button', { name: 'Назад', exact: true });
export const quizRepeat = (page: Page) => page.getByRole('button', { name: 'Пройти ещё раз', exact: true });
export const quizScore = (page: Page) => page.locator('[data-score-fraction]');
export const quizReview = (page: Page) => page.getByText('Разбор ответов', { exact: true });
export async function expectQuizStep(page: Page, quiz: Quiz, index: number) {
  await expect(page.locator('.p-study-practice fieldset:visible')).toHaveCount(1);
  await expect(quizGroup(page, quiz[index])).toBeVisible();
  await expect(page.getByText(`Вопрос ${index + 1} из ${quiz.length}`, { exact: true })).toBeVisible();
}

export async function expectUngradedQuiz(page: Page) {
  await expect(quizScore(page)).toHaveCount(0);
  await expect(quizReview(page)).toHaveCount(0);
  await expect(page.getByText(/^(Верно!|Правильный ответ:)/)).toHaveCount(0);
}
export const scoreText = (score: number, quiz: Quiz) => `Верных ответов: ${score} из ${quiz.length}`;
export const correctChoices = (quiz: Quiz) => quiz.map((question) => question.correct);
export const wrongChoice = (question: Quiz[number]) => (question.correct + 1) % question.options.length;
export const quizGroup = (page: Page, question: Quiz[number]) =>
  page.getByRole('group', { name: question.prompt, exact: true });

export async function chooseAnswer(page: Page, question: Quiz[number], index: number) {
  // Scope by question AND literal option: this catches changes to quiz wiring as
  // well as repeated short answers across different questions.
  const choice = quizGroup(page, question).getByRole('radio', { name: question.options[index], exact: true });
  await choice.locator('..').click();
  await expect(choice).toBeChecked();
}

export async function fillQuiz(page: Page, quiz: Quiz, answers = correctChoices(quiz)) {
  await expectQuizStep(page, quiz, 0);
  for (const [i, choice] of answers.entries()) {
    await chooseAnswer(page, quiz[i], choice);
    if (i < quiz.length - 1) await quizNext(page).click();
  }
  await expectQuizStep(page, quiz, Math.min(answers.length, quiz.length - 1));
  await expectUngradedQuiz(page);
}
const subjectToolbar = (page: Page) => page.getByRole('toolbar', { name: 'Фильтры по предметам' });
export const studySubject = (page: Page, name: string) =>
  subjectToolbar(page).getByRole('button', { name, exact: true });

export async function chooseStudySubject(page: Page, label: string) {
  const toolbar = subjectToolbar(page);
  await toolbar.getByRole('button', { name: 'Предмет', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Предметы', exact: true });
  const choice = dialog.getByRole('button', { name: label, exact: true });
  await expect(choice).toHaveAttribute('aria-pressed', 'false');
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(studySubject(page, label)).toHaveAttribute('aria-pressed', 'true');
}
