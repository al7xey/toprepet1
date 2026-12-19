import { expect, test } from '@playwright/test';
import bank from '../backend/learning/fixtures/study_examples.json' with { type: 'json' };

import { correctChoices, fillQuiz, quizReview, quizSubmit, wrongChoice } from './study-answers';

const local = /^http:\/\/127\.0\.0\.1:\d+$/;
const bySubject = new Map<string, typeof bank>();
for (const topic of bank) {
  const subjects = bySubject.get(topic.subjectKey) ?? [];
  subjects.push(topic);
  bySubject.set(topic.subjectKey, subjects);
}

for (const [subject, topics] of bySubject) {
  test(`все тесты раздела ${subject} проверяются с отключённым API`, async ({ page, baseURL }, info) => {
    test.skip(info.project.name !== 'desktop' || !local.test(baseURL ?? '')
      || !local.test(process.env.E2E_OFFLINE_API_URL ?? ''), 'Проверяем сборку с отключённым API на десктопе.');
    const unexpectedWrites: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/study-results/')) unexpectedWrites.push(request.url());
    });
    for (const { slug, quiz } of topics) {
      expect(quiz.length).toBe(10);
      await page.goto(`/learn/${subject}/${slug}?practice=library`);
      await expect(quizSubmit(page)).toHaveCount(0);
      // Exactly one deliberately wrong answer: checks the full denominator and rounding.
      const last = quiz.length - 1;
      await fillQuiz(page, quiz, correctChoices(quiz).map((answer, i) => i === last ? wrongChoice(quiz[i]) : answer));
      await quizSubmit(page).click();
      const score = quiz.length - 1;
      await expect(page.locator('[data-score-fraction]')).toHaveText(`Верных ответов: ${score} из ${quiz.length}`);
      await expect(page.getByText(`${Math.round(score * 100 / quiz.length)}%`, { exact: true })).toBeVisible();
      await quizReview(page).click();
      await expect(page.getByText(/^(Правильный ответ:|Неверно)/)).toHaveCount(1);
      await expect(page.getByRole('link', { name: 'Результаты в профиле' })).toHaveCount(0);
    }
    expect(unexpectedWrites).toEqual([]);
  });
}
