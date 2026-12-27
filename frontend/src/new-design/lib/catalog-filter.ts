import type { TutorFilter } from '../api/types';
const KEYS = ['query', 'subject', 'sort', 'priceMin', 'priceMax', 'intro', 'ready', 'durationMin', 'lessonFormat', 'lessonBudgetMax'];
const price = (value: string | null) => value !== null && value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 1_000_000 ? Number(value) : undefined;
export function readCatalogFilter(params: URLSearchParams, subjects: readonly string[]): TutorFilter {
  const sort = params.get('sort');
  const requested = params.getAll('subject');
  const selected = subjects.filter((subject) => requested.includes(subject));
  const raw=price(params.get('durationMin')),durationMin=raw!=null&&raw>=15&&raw<=240?raw:undefined;
  const format=params.get('lessonFormat');
  const low = price(params.get('priceMin')), high = price(params.get('priceMax'));
  // Old shared searches may contain reversed bounds.
  const [priceMin, priceMax] = low != null && high != null && low > high ? [high, low] : [low, high];
  return {
    durationMin,lessonFormat:format==='online'||format==='in_person'?format:undefined,
    lessonBudgetMax:durationMin?price(params.get('lessonBudgetMax')):undefined,
    query: params.get('query')?.trim().slice(0, 200) || undefined,
    ...(selected.length > 1 ? { subjects: selected } : { subject: selected[0] }),
    sort: sort === 'price_asc' || sort === 'price_desc' ? sort : 'recommended',
    priceMin, priceMax,
    readyNow: params.get('ready') === '1' || undefined,
    hasIntro: params.get('intro') === '1' || undefined,
  };
}
export function writeCatalogFilter(current: URLSearchParams, filter: TutorFilter): URLSearchParams {
  const next = new URLSearchParams(current);
  KEYS.forEach((key) => next.delete(key));
  if (filter.query) next.set('query', filter.query);
  for (const subject of filter.subjects ?? (filter.subject ? [filter.subject] : [])) next.append('subject', subject);
  if (filter.sort && filter.sort !== 'recommended') next.set('sort', filter.sort);
  if (filter.priceMin != null) next.set('priceMin', String(filter.priceMin));
  if (filter.priceMax != null) next.set('priceMax', String(filter.priceMax));
  if (filter.readyNow) next.set('ready', '1');
  if (filter.hasIntro) next.set('intro', '1');
  if(filter.durationMin){next.set('durationMin',String(filter.durationMin));if(filter.lessonBudgetMax!=null)next.set('lessonBudgetMax',String(filter.lessonBudgetMax));}
  if(filter.lessonFormat)next.set('lessonFormat',filter.lessonFormat);
  return next;
}
