import { describe, expect, it } from 'vitest';
import { afterEmailCheck, afterSignup } from './navigation';
import { homeQuery } from '../../lib/home-query';

describe('Переходы после регистрации', () => {
  it.each([['student', '/me/account'], ['tutor', '/tutor/account']] as const)('%s', (role, account) => {
    const user = { role, onboarded: false };
    expect(afterSignup(user)).toBe(account);
    expect(afterEmailCheck(user, 'https://example.org').to).toBe(account);
    expect(afterSignup(user, '/learn')).toBe('/learn');
  });
  it('переносит только текст запроса', () => {
    expect(homeQuery({ homeQuery: '  Алгебра  ' })).toBe('Алгебра');
    expect(homeQuery({ homeQuery: ['a'] })).toBe('');
    expect(homeQuery(null)).toBe('');
  });
});
