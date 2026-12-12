import { cookieChoice } from '../../shared/lib/cookie-consent';

export type EntrySource = 'learn' | 'search';
const KEY = 'toprepet-path-visit';
const WINDOW = 30 * 60 * 1000;
type Visit = { token: string; at: number };
type Visits = Partial<Record<EntrySource, Visit>>;

export function clearEntryVisits() {
  try { sessionStorage.removeItem(KEY); } catch { /* No storage. */ }
}

export function entryVisit(source?: EntrySource, create = false): string | undefined {
  if (cookieChoice() !== 'all') {
    clearEntryVisits();
    return;
  }
  if (!source) return;
  try {
    const visits = (JSON.parse(sessionStorage.getItem(KEY) ?? 'null') || {}) as Visits;
    const now = Date.now();
    const previous = visits[source];
    if (previous && now >= previous.at && now - previous.at < WINDOW) return previous.token;
    if (!create) return;
    const token = globalThis.crypto?.randomUUID?.();
    if (!token) return;
    visits[source] = { token, at: now };
    sessionStorage.setItem(KEY, JSON.stringify(visits));
    return token;
  } catch { /* Missing storage or crypto must not block navigation. */ }
}
