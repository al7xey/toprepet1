import type { ListState } from './catalog-list';

interface CatalogSnapshot {
  search: string;
  scrollY: number;
  tutorId: string;
  list: ListState;
}

/** Preserve the catalogue breadcrumb when the profile opens a booking form. */
export interface TutorProfileOrigin {
  back?: string;
  readyCatalogBack?: string;
  catalogAnchor?: CatalogAnchor;
  afterBooking?: boolean;
  /** Profile reached via the guest message back link, not browser Back. */
  afterContact?: boolean;
  /** The last selected slot is only a draft, never a reservation. */
  bookingStart?: string | null;
}

export interface TutorBookingState {
  profileOrigin?: TutorProfileOrigin;
}

export interface BookingAuthContinuation {
  booking: { destination: string; state: TutorBookingState };
}

export const isBookingFormPath = (path: string) => /^\/book\/[a-z0-9_-]+\/?$/i.test(path);

/** Keep only catalogue navigation from the exact booking URL that required sign-in. */
export function bookingAuthContinuation(path: string, search: string, state: unknown): BookingAuthContinuation | undefined {
  if (!isBookingFormPath(path)) return;
  const origin = (state as TutorBookingState | null)?.profileOrigin;
  if (!origin?.back || !/^\/teachers\/?(?:\?|$)/.test(origin.back)) return;
  return { booking: { destination: path + search, state: { profileOrigin: origin } } };
}

export function resumeBookingState(state: unknown, destination: string): TutorBookingState | undefined {
  const booking = (state as BookingAuthContinuation | null)?.booking;
  return booking?.destination === destination ? booking.state : undefined;
}


export interface CatalogAnchor {
  key: string;
  savedAt: number;
  scrollY: number;
  tutorId: string;
  count: number;
}

const snapshots = new Map<string, CatalogSnapshot & { savedAt: number }>();

export const markCatalogReturn = (
  key: string,
  value: CatalogSnapshot,
): CatalogAnchor => {
  const savedAt = Date.now();
  snapshots.delete(key);
  snapshots.set(key, { ...value, savedAt });
  if (snapshots.size > 4) snapshots.delete(snapshots.keys().next().value!);

  // The React cache dies on reload. Keep only a small bookmark on this history
  // entry for browser Back, not tutor records or search text in web storage.
  const anchor = {
    key,
    savedAt,
    scrollY: value.scrollY,
    tutorId: value.tutorId,
    count: value.list.items.length,
  };
  try {
    const current = window.history.state;
    window.history.replaceState(
      { ...current, usr: { ...current?.usr, catalogAnchor: anchor } },
      '',
    );
  } catch {
    /* History writes can be limited; ordinary in-app return still works. */
  }
  return anchor;
};

export function getCatalogReturn(location: {
  key: string;
  pathname: string;
  search: string;
  state: unknown;
}) {
  if (!/^\/teachers\/?$/u.test(location.pathname)) return;
  const anchor = (location.state as { catalogAnchor?: CatalogAnchor } | null)
    ?.catalogAnchor;
  // A desktop return link creates a new entry. After opening another tutor,
  // browser Back must prefer that entry's own bookmark over the older one.
  const saved =
    snapshots.get(location.key) ?? (anchor && snapshots.get(anchor.key));
  if (
    saved &&
    saved.search === location.search &&
    Date.now() - saved.savedAt <= 120_000
  )
    return { ...saved, count: saved.list.items.length };
  if (anchor && Date.now() - anchor.savedAt <= 120_000)
    return { ...anchor, list: undefined };
}
