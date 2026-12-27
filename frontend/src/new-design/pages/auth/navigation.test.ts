import { describe, expect, it } from 'vitest';
import { afterEmailCheck, afterSignup, authIntent, recoveryLinks } from './navigation';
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

it('describes exact internal journeys without IDs', () => {
  expect(authIntent('/book/t1?subject=math')).toMatch(/записи/);
  expect(authIntent('/account/subscription?product=plus')).toMatch(/не пройдет автоматически/);
  expect(authIntent('/me/requests/new/')).toMatch(/заявке/);
  expect(authIntent('/book/t1/extra')).toBeUndefined();
  expect(authIntent('https://outside.invalid/me/favorites')).toBeUndefined();
});
it('keeps only the matching booking breadcrumb through signup and verification', () => {
  const destination='/book/t-1?kind=regular';
  const state={booking:{destination,state:{profileOrigin:{back:'/teachers/?query=math'}}}};
  expect(recoveryLinks(destination,state).state).toEqual(state);
  expect(recoveryLinks('/book/t-2',state).state).toBeUndefined();
});
