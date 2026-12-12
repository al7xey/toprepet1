import { describe, expect, it } from 'vitest';
import { safeNext } from './safeNext';

describe('safeNext', () => {
  it('пропускает внутренние адреса с параметрами', () => {
    expect(safeNext('/book/english?kind=regular&start=2026-10-17T10%3A00%3A00.000Z', '/me/lessons')).toBe('/book/english?kind=regular&start=2026-10-17T10%3A00%3A00.000Z');
    expect(safeNext('/me/lessons', '/')).toBe('/me/lessons');
  });
  it('отбрасывает чужие и подозрительные адреса', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '', null, undefined]) {
      expect(safeNext(bad as string | null | undefined, '/me/lessons')).toBe('/me/lessons');
    }
  });
  it('не возвращает обратно на страницы входа', () => {
    for (const path of ['/login?next=/x', '/signup', '/LOGIN#again', '/x/../verify-email', '/%76erify-email', '/auth/%76erify?token=test-only']) {
      expect(safeNext(path, '/me/lessons')).toBe('/me/lessons');
    }
    for (const path of ['/a/..//other.example', '/%2Fother.example', '/%5Cother.example', '/broken%E0%A4']) {
      expect(safeNext(path, '/me/lessons')).toBe('/me/lessons');
    }
  });
});
