import type { ListState } from './catalog-list';

interface CatalogSnapshot {
  search: string;
  scrollY: number;
  tutorId: string;
  list: ListState;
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
