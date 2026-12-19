import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import privatePages from '../shared/config/private-seo-pages.json';

function metadataPaths(route: string): string[] {
  return route.split('/').filter(Boolean).reduce<string[]>((paths, segment) =>
    segment.endsWith('?')
      ? paths.flatMap((path) => [path, `${path}/${segment.slice(0, -1)}`])
      : paths.map((path) => `${path}/${segment}`), [''],
  ).map((path) => path || '/');
}

test('каждый маршрут авторизации и кабинетов имеет собственные метаданные', () => {
  const routes = ['auth', 'student', 'tutor', 'requests', 'tutorprofile', 'admin'].flatMap((file) => {
    const source = readFileSync(new URL(`../new-design/routes/${file}.tsx`, import.meta.url), 'utf8');
    return [...source.matchAll(/<Route path="([^"]+)"/g)].flatMap((match) => metadataPaths(match[1]));
  });
  for (const route of routes) expect(privatePages, route).toHaveProperty(route);
  expect(new Set(Object.values(privatePages)).size).toBe(Object.keys(privatePages).length);
});
