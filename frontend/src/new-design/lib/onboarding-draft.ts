// A voluntary onboarding draft belongs to this account and this browser tab.
// It survives a page refresh, not an explicit sign-out or completion.
export const ONBOARDING_FOR_WHOM = ['Для себя', 'Для ребёнка'] as const;
export const ONBOARDING_GOALS = ['Подтянуть школьную программу', 'Подготовиться к экзамену', 'Разговорная практика', 'Работа и карьера', 'Другое'];
const KEY = 'toprepet-onboarding-draft-v1';
type ForWhom = (typeof ONBOARDING_FOR_WHOM)[number];
export interface OnboardingDraft { forWhom: ForWhom | null; subjects: string[]; goal: string | null }
export function readOnboardingDraft(owner: string): OnboardingDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const draft: unknown = JSON.parse(raw);
    if (!draft || typeof draft !== 'object' || !('owner' in draft) || draft.owner !== owner) {
      sessionStorage.removeItem(KEY); return null;
    }
    const data = draft as Partial<OnboardingDraft>;
    return {
      forWhom: ONBOARDING_FOR_WHOM.find(value => value === data.forWhom) ?? null,
      subjects: Array.isArray(data.subjects) ? [...new Set(data.subjects.filter((name): name is string => typeof name === 'string' && !!name.trim() && Array.from(name).length <= 80))].slice(0, 12) : [],
      goal: ONBOARDING_GOALS.find(value => value === data.goal) ?? null,
    };
  } catch { return null; }
}
export function writeOnboardingDraft(owner: string, draft: OnboardingDraft) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ owner, ...draft })); } catch { /* Storage may be unavailable. */ }
}
export function clearOnboardingDraft(owner?: string) {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!owner || (raw && JSON.parse(raw)?.owner === owner)) sessionStorage.removeItem(KEY);
  } catch { /* Storage may be unavailable. */ }
}
