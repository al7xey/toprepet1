import { expect, test } from 'vitest';
import { studyExamples } from '../../shared/config/public-data';
import { examples } from './study-examples';

test('каждый встроенный тест доступен целиком и без вымышленного автора', () => {
  const subjects = new Map<string, number>();
  for (const [index, topic] of examples.entries()) {
    const { author, authorId, related, ...lesson } = topic;
    expect({ author, authorId, related }).toEqual({ author: null, authorId: null, related: [] });
    expect(lesson).toEqual(studyExamples[index]);
    subjects.set(topic.subjectKey, (subjects.get(topic.subjectKey) ?? 0) + 1);
    expect(topic.quiz, `${topic.subjectKey}/${topic.slug}`).toHaveLength(10);
    expect(new Set(topic.quiz.map((q) => q.prompt.trim().toLowerCase())).size).toBe(10);
    for (const q of topic.quiz) {
      expect(new Set(q.options.map((option) => option.trim().toLowerCase())).size).toBe(q.options.length);
      expect(q.options[q.correct]).toBeTruthy();
      expect(q.explanation.trim()).not.toBe('');
    }
  }
  expect(examples).toHaveLength(studyExamples.length);
  expect(examples).toHaveLength(40);
  expect(examples.reduce((size, item) => size + item.quiz.length, 0)).toBe(400);
  expect(subjects.size).toBeGreaterThanOrEqual(10);
  expect(Math.min(...subjects.values())).toBeGreaterThanOrEqual(4);
});
