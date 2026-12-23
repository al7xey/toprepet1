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

it('восстанавливает текущий вопрос после пропуска без ответов в этой записи истории', () => {
  const history = mockHistory();
  saveAttempt(topic, { answers: {}, checked: false, step: 4 });
  expect(readAttempt(topic)).toEqual({ answers: {}, checked: false, step: 4 });
  expect(history.state).toMatchObject({ idx: 4, key: 'lesson', usr: { from: '/learn' } });

  saveAttempt(topic, { answers: { 0: '1' }, checked: false, step: 7 });
  expect(readAttempt(topic)).toEqual({ answers: { 0: '1' }, checked: false, step: 7 });
  expect(readAttempt({ ...topic, slug: 'other' })).toEqual(empty);

  saveAttempt(topic, empty);
  expect(readAttempt(topic)).toEqual(empty);
  expect(history.state).not.toHaveProperty('studyAttempt');
});

it('не открывает несуществующий номер и не показывает итог неполной попытки', () => {
  mockHistory();
  for (const step of [topic.quiz.length, Infinity, 1.5, -1, 0]) {
    saveAttempt(topic, { answers: { 0: '1' }, checked: true, step });
    expect(readAttempt(topic)).toEqual({ answers: { 0: '1' }, checked: false });
  }
});


it('восстанавливает подтверждение записи только для той же сессии и завершённой попытки', () => {
  const history = mockHistory();
  const accepted = { ...attempt, recorded: true as const };
  saveAttempt(topic, accepted, 'learner-one');
  expect(readAttempt(topic, 'learner-one')).toEqual(accepted);
  expect(readAttempt(topic, 'learner-two')).toEqual(empty);
  expect(readAttempt(topic)).toEqual(empty);
  saveAttempt(topic, { ...accepted, checked: false }, 'learner-one');
  expect(readAttempt(topic, 'learner-one')).toEqual({ answers: attempt.answers, checked: false });
  // Старые записи без владельца нельзя считать заведомо гостевыми.
  delete (history.state.studyAttempt as { owner?: string }).owner;
  expect(readAttempt(topic)).toEqual(empty);
});

it('ответ API не переписывает состояние другой записи истории, открытой во время сохранения', () => {
  const history = mockHistory();
  const original = structuredClone(history.state);
  saveAttempt(topic, { ...attempt, recorded: true }, 'learner-one', 'another-entry');
  expect(history.state).toEqual(original);
});

it('после входа восстанавливает подтверждённый результат только владельцу и не воскрешает его после сброса', () => {
  const history = mockHistory();
  const accepted = { ...attempt, recorded: true as const, attemptId: '31993b38-d470-4a75-8a35-d098dd7efcb0' };
  saveAttempt(topic, accepted, 'owner');
  history.state = { key: 'next', usr: { confirmedStudyAttempt: history.state.studyAttempt, from: '/learn' } };
  expect(readAttempt(topic, 'owner')).toEqual(accepted);
  expect(readAttempt(topic, 'another')).toEqual(empty);
  saveAttempt(topic, empty, 'owner', 'next');
  expect(readAttempt(topic, 'owner')).toEqual(empty);
  expect(history.state.usr).toEqual({ from: '/learn' });
});
