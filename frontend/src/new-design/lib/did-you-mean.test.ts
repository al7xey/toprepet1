import { expect, it } from 'vitest';
import { subjects } from '../../entities/lesson';
import { suggestSubject } from './did-you-mean';

it('does not correct a known subject when filters leave no results', () => {
  for (const subject of subjects) {
    expect(
      suggestSubject(subject.toUpperCase().replaceAll(' ', '  '), subjects),
      subject,
    ).toBeNull();
    expect(suggestSubject(subject, subjects), subject).toBeNull();
  }
});

it('offers a multi-word correction only until the user accepts it', () => {
  const match = suggestSubject('Англиский язык', subjects);
  expect(match).toBe('Английский язык');
  expect(suggestSubject(match!, subjects)).toBeNull();
});
