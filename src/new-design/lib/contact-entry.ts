import { cookieChoice } from '../../shared/lib/cookie-consent';

type Entry = 'learn' | 'search';
const key = 'toprepet-contact-entry';
const windowMs = 30 * 60 * 1000;

// Last explicit homepage choice in this tab. Login may redirect, so React
// navigation state alone is not enough. Never store a user, tutor or chat ID.
export function rememberEntry(source?: Entry) {
  try {
    if (!source || cookieChoice() === 'necessary') sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({ source, at: Date.now() }));
  } catch { /* Missing storage must not block navigation. */ }
}

export function contactEntry(): Entry | undefined {
  try {
    const entry = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (!entry) return;
    const age = Date.now() - entry.at;
    if (cookieChoice() !== 'necessary' && typeof entry.at === 'number' && age >= 0 && age < windowMs &&
      (entry.source === 'learn' || entry.source === 'search')) return entry.source;
    rememberEntry();
  } catch { /* Unknown source, including SSR and unavailable storage. */ }
}
