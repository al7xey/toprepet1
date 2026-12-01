export const FAVORITES_KEY = 'toprepet-saved-tutors-v1';

export function savedTutorIds(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleSavedTutor(id: string): boolean {
  const ids = savedTutorIds();
  const added = !ids.includes(id);
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(added ? [...ids, id] : ids.filter((saved) => saved !== id)));
  return added;
}
