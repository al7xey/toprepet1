import drafts from '../../../backend/learning/fixtures/study_examples.json';
import type { StudyTopic } from './study';

// Не приписываем непроверенные примеры репетиторам.
export const examples: StudyTopic[] = drafts.map((row) => ({
  ...row,
  author: null,
  authorId: null,
  related: [],
}));
