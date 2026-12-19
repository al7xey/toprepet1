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
export const quizCheck = (page: Page) => page.getByRole('button', { name: 'Проверить', exact: true });
export const quizScore = (page: Page) => page.locator('.p-study-score, [data-score-fraction]');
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
  await expect(page.locator('.p-study-practice fieldset')).toHaveCount(quiz.length);
  for (const [i, choice] of answers.entries()) await chooseAnswer(page, quiz[i], choice);
}
