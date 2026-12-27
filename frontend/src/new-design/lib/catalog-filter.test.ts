import { expect, it } from 'vitest';
import { readCatalogFilter, writeCatalogFilter } from './catalog-filter';
it('round trips catalogue filters and retains campaign parameters', () => {
  const filter = { query: 'Анна', subject: 'Русский язык', priceMin: 0, priceMax: 2000, hasIntro: true, sort: 'price_desc' as const };
  const params = writeCatalogFilter(new URLSearchParams('utm_source=test&query=old&cursor=unused'), filter);
  expect(params.get('utm_source')).toBe('test');
  expect(readCatalogFilter(params, ['Русский язык'])).toEqual(filter);
  const reset = writeCatalogFilter(params, { sort: 'recommended' });
  expect(reset.has('query')).toBe(false);
  expect(reset.has('subject')).toBe(false);
});
it.each(['-1', 'NaN', '1.5', '1000001', 'Infinity', ''])('rejects invalid price %s', (value) => {
  const filter = readCatalogFilter(new URLSearchParams({ priceMin: value, sort: 'injection', subject: 'unknown' }), ['Математика']);
  expect(filter.priceMin).toBeUndefined();
  expect(filter.subject).toBeUndefined();
  expect(filter.sort).toBe('recommended');
});

it('preserves multiple supported subjects and removes duplicates from the URL', () => {
  const subjects = ['Английский язык', 'Физика'];
  const params = writeCatalogFilter(new URLSearchParams(), { subjects });
  params.append('subject', subjects[0]);
  params.append('subject', 'unknown');
  const filter = readCatalogFilter(params, subjects);
  expect(filter.subjects).toEqual(subjects);
  expect(writeCatalogFilter(params, filter).getAll('subject')).toEqual(subjects);
});

it('opens a shared reversed range as a usable interval', () => {
  const result = readCatalogFilter(new URLSearchParams('priceMin=2000&priceMax=900'), []);
  expect([result.priceMin, result.priceMax]).toEqual([900,2000]);
});
