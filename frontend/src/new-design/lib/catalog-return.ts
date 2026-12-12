import type { ListState } from './catalog-list';

export interface CatalogSnapshot {
  search: string;
  scrollY: number;
  tutorId: string;
  list: ListState;
}

const snapshots = new Map<string, CatalogSnapshot & { savedAt: number }>();

export const markCatalogReturn = (key: string, value: CatalogSnapshot) => {
  snapshots.delete(key);
  snapshots.set(key, { ...value, savedAt: Date.now() });
  if (snapshots.size > 4) snapshots.delete(snapshots.keys().next().value!);
};

export function getCatalogReturn(location: {
  key: string;
  pathname: string;
  search: string;
  state: unknown;
}) {
  if (!/^\/teachers\/?$/u.test(location.pathname)) return;
  const from = (location.state as { restoreCatalogFrom?: string } | null)
    ?.restoreCatalogFrom;
  const saved = snapshots.get(from ?? location.key);
  if (
    saved &&
    saved.search === location.search &&
    Date.now() - saved.savedAt <= 120_000
  )
    return saved;
}
