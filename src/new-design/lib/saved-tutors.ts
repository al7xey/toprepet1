import { useMemo, useSyncExternalStore } from 'react';

const FAVORITES_KEY = 'toprepet-saved-tutors-v1';
const CHANGE_EVENT = 'toprepet:saved-tutors';

function snapshot(): string {
  try {
    return localStorage.getItem(FAVORITES_KEY) ?? '[]';
  } catch {
    return '[]';
  }
}

function parseIds(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function subscribe(update: () => void) {
  window.addEventListener(CHANGE_EVENT, update);
  window.addEventListener('storage', update);
  return () => {
    window.removeEventListener(CHANGE_EVENT, update);
    window.removeEventListener('storage', update);
  };
}

export function useSavedTutorIds(): string[] {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '[]');
  return useMemo(() => parseIds(raw), [raw]);
}

export function toggleSavedTutor(id: string): boolean {
  const ids = parseIds(snapshot());
  const added = !ids.includes(id);
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(added ? [...ids, id] : ids.filter((saved) => saved !== id)));
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return added;
}
