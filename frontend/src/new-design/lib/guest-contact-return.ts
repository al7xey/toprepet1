import type { CatalogAnchor, TutorProfileOrigin } from './catalog-return';

const catalogPath = (value: unknown): string | undefined =>
  typeof value === 'string' && /^\/teachers\/?(?:\?[^#]*)?$/u.test(value) ? value : undefined;

function catalogAnchor(value: unknown): CatalogAnchor | undefined {
  const a = value as CatalogAnchor | null;
  if (!a || typeof a.key !== 'string' || typeof a.tutorId !== 'string' ||
      !Number.isFinite(a.savedAt) || !Number.isFinite(a.scrollY) || !Number.isFinite(a.count) || a.count < 0) return;
  return { key: a.key, tutorId: a.tutorId, savedAt: a.savedAt, scrollY: a.scrollY, count: a.count };
}

function profileOrigin(value: unknown): TutorProfileOrigin {
  const source = (value as TutorProfileOrigin | null) ?? {};
  const back = catalogPath(source.back);
  if (back) return { back, catalogAnchor: catalogAnchor(source.catalogAnchor), afterContact: true };
  if (source.back === '/#sky-tutors' || source.back === '/for-repetitor/#tutor-examples') return {back:source.back,afterContact:true};
  if (source.back === '/ready')
    return { back: '/ready', readyCatalogBack: catalogPath(source.readyCatalogBack), afterContact: true };
  return { afterContact: true };
}

function profileSearch(value: unknown): string {
  const original = new URLSearchParams(typeof value === 'string' ? value : '');
  const query = new URLSearchParams();
  const subject = original.get('subject'), duration = original.get('durationMin');
  if (subject && subject.length <= 200) query.set('subject', subject);
  if (duration && /^\d{1,3}$/u.test(duration) && Number(duration) > 0) query.set('durationMin', duration);
  return query.size ? '?' + query.toString() : '';
}

/** Only UI breadcrumbs. No session data or draft text is stored here or in a URL. */
export function guestProfileContactState(tutor: string, search: string, origin: TutorProfileOrigin) {
  return { guestContactReturn: { kind: 'profile' as const, tutor, search: profileSearch(search), origin: profileOrigin(origin) } };
}

export function guestReadyContactState(tutor: string, catalog: string) {
  return { guestContactReturn: { kind: 'ready' as const, tutor, catalog: catalogPath(catalog) } };
}

/** Destinations are constructed from known local routes and the same displayed tutor. */
export function guestContactBack(state: unknown, tutor: string): { to: string; label: string; state?: unknown } {
  const origin = (state as { guestContactReturn?: { kind?: unknown; tutor?: unknown; search?: unknown; origin?: unknown; catalog?: unknown } } | null)?.guestContactReturn;
  const path = '/teachers/' + encodeURIComponent(tutor) + '/';
  if (origin?.tutor !== tutor) return { to: path, label: 'К анкете' };
  if (origin.kind === 'ready') return { to: '/ready', label: 'К готовым помочь сейчас', state: { catalogBack: catalogPath(origin.catalog) } };
  if (origin.kind === 'profile') return { to: path + profileSearch(origin.search), label: 'К анкете', state: profileOrigin(origin.origin) };
  return { to: path, label: 'К анкете' };
}
