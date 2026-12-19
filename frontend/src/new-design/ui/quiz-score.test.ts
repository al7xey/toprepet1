import { describe, expect, it } from 'vitest';
import { quizPercent } from './quiz-score';

describe('quizPercent', () => {
  it.each([[0, 3, 0], [1, 3, 33], [2, 3, 67], [3, 3, 100], [-1, 2, 0], [4, 3, 100], [0, 0, 0]])(
    '%d из %d отображается как %d%%',
    (score, total, expected) => expect(quizPercent(score, total)).toBe(expected),
  );
});
