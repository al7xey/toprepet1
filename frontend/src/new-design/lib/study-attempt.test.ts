import { afterEach, expect, it, vi } from 'vitest';
import { examples } from '../api/study-examples';
import { readAttempt, saveAttempt } from './study-attempt';

const topic = examples.find((item) => item.subjectKey === 'math' && item.slug === 'percent')!;
const attempt = { answers: Object.fromEntries(topic.quiz.map((q, i) => [i, String(q.correct)])), checked: true };
const empty = { answers: {}, checked: false };

function mockHistory() {
  const history = {
    state: { idx: 4, key: 'lesson', usr: { from: '/learn' } } as Record<string, unknown>,
    replaceState(state: Record<string, unknown>) { this.state = state; },
  };
  vi.stubGlobal('window', { history });
  return history;
}

afterEach(() => vi.unstubAllGlobals());

it('не записывает текст вопроса, не затирает историю маршрутизатора и убирает попытку после сброса', () => {
  const history = mockHistory();
  const original = structuredClone(history.state);
  saveAttempt(topic, attempt);
  expect(readAttempt(topic)).toEqual(attempt);
  expect(history.state).toMatchObject(original);
  expect(JSON.stringify(history.state)).not.toContain(topic.quiz[0].prompt);
  saveAttempt(topic, empty);
  expect(history.state).toEqual(original);
});

it('не переносит выбор между темами или после перестановки вариантов в той же теме', () => {
  mockHistory();
  saveAttempt(topic, attempt);
  expect(readAttempt({ ...topic, slug: 'other' })).toEqual(empty);
  const question = topic.quiz[0];
  const rest = topic.quiz.slice(1);
  const quiz = [{ ...question, options: [...question.options].reverse() }, ...rest];
  expect(readAttempt({ ...topic, quiz })).toEqual(empty);
  const differentCorrect = (question.correct + 1) % question.options.length;
  expect(readAttempt({ ...topic, quiz: [{ ...question, correct: differentCorrect }, ...rest] })).toEqual(empty);
});

it('не показывает счёт при пропущенном вопросе или недопустимом варианте', () => {
  mockHistory();
  const incomplete = { ...attempt.answers };
  delete incomplete[topic.quiz.length - 1];
  saveAttempt(topic, { answers: incomplete, checked: true });
  expect(readAttempt(topic)).toEqual({ answers: incomplete, checked: false });
  saveAttempt(topic, { answers: { ...attempt.answers, 0: '999' }, checked: true });
  expect(readAttempt(topic)).toEqual(empty);
});

it('запрет браузера на доступ к истории не мешает проходить тест', () => {
  vi.stubGlobal('window', { get history() { throw new Error('history unavailable'); } });
  expect(readAttempt(topic)).toEqual(empty);
  expect(() => saveAttempt(topic, attempt)).not.toThrow();
});
