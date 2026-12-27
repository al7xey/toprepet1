import { ASSISTANT_MESSAGE_LIMIT } from '../../lib/request-limits';

export const GUEST_MAX_LENGTH = ASSISTANT_MESSAGE_LIMIT;
export const GUEST_STORAGE_KEY = 'toprepet-guest-assistant-v1';

const MAX_THREADS = 20;
const MAX_TURNS = 24;
const MAX_ANSWER = 12_000;
const MAX_SNAPSHOT = 700_000;

export type GuestAnswer = { text: string; source: 'gigachat' | 'demo'; subjectCatalogUrl: string | null };
export type GuestTurn = { id: string; question: string; answer: GuestAnswer | null };
export type GuestThread = { humanHelp?: 'offered'|'declined'; id: string; title: string; updatedAt: number; turns: GuestTurn[] };
export type GuestHistory = { activeId: string | null; threads: GuestThread[] };
export const EMPTY_GUEST_HISTORY: GuestHistory = { activeId: null, threads: [] };

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null;
const safeId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9-]{1,80}$/iu.test(value);
const subjectOnly = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 240 || !/^\/teachers\/?\?/u.test(value)) return false;
  const url = new URL(value, 'https://toprepet.invalid');
  return !url.hash && [...url.searchParams.keys()].join() === 'subject' && Boolean(url.searchParams.get('subject')?.trim());
};

export function normalGuestAnswer(value: unknown): GuestAnswer | null {
  if (!isRecord(value) || typeof value.text !== 'string' || !value.text.trim() || (value.source !== 'gigachat' && value.source !== 'demo')) return null;
  return { text: value.text.slice(0, MAX_ANSWER), source: value.source, subjectCatalogUrl: subjectOnly(value.subjectCatalogUrl) ? value.subjectCatalogUrl : null };
}

export function readGuestHistory(raw: string | null): GuestHistory {
  if (!raw || raw.length > MAX_SNAPSHOT) return EMPTY_GUEST_HISTORY;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || !Array.isArray(data.threads)) return EMPTY_GUEST_HISTORY;
    const threads: GuestThread[] = [];
    const ids = new Set<string>();
    for (const thread of data.threads.slice(0, MAX_THREADS)) {
      if (!isRecord(thread) || !safeId(thread.id) || ids.has(thread.id) || typeof thread.updatedAt !== 'number' || !Number.isFinite(thread.updatedAt) || !Array.isArray(thread.turns)) continue;
      const turns: GuestTurn[] = [];
      const turnIds = new Set<string>();
      for (const turn of thread.turns.slice(-MAX_TURNS)) {
        if (!isRecord(turn) || !safeId(turn.id) || turnIds.has(turn.id) || typeof turn.question !== 'string' || !turn.question.trim()) continue;
        turns.push({ id: turn.id, question: Array.from(turn.question).slice(0, GUEST_MAX_LENGTH).join(''), answer: normalGuestAnswer(turn.answer) });
        turnIds.add(turn.id);
      }
      if (!turns.length) continue;
      ids.add(thread.id);
      threads.push({ ...(thread.humanHelp==='offered'||thread.humanHelp==='declined'?{humanHelp:thread.humanHelp}:{}),id: thread.id, title: guestTitle(typeof thread.title === 'string' && thread.title.trim() ? thread.title : turns[0].question), updatedAt: thread.updatedAt, turns: turns.filter((turn, index) => turn.answer || index === turns.length - 1) });
    }
    threads.sort((a, b) => b.updatedAt - a.updatedAt);
    return { activeId: threads.some(t => t.id === data.activeId) ? data.activeId as string : null, threads };
  } catch {
    return EMPTY_GUEST_HISTORY;
  }
}

export function limitGuestHistory(data: GuestHistory): GuestHistory {
  const threads = data.threads.toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_THREADS).map(t => ({ ...t, turns: t.turns.slice(-MAX_TURNS) }));
  while (threads.length > 1 && JSON.stringify(threads).length > MAX_SNAPSHOT - 1000) threads.pop();
  return { activeId: threads.some(t => t.id === data.activeId) ? data.activeId : null, threads };
}

export function guestTitle(question: string) {
  const text = question.replace(/\s+/gu, ' ').trim();
  const chars=Array.from(text);
  return chars.length > 66 ? chars.slice(0,63).join('').trimEnd() + '…' : text;
}

export function guestContext(turns: GuestTurn[], includeDemo = false) {
  return turns.filter(t => t.answer && (includeDemo || t.answer.source !== 'demo')).slice(-3).flatMap(t => [
    { role: 'user' as const, text: t.question },
    { role: 'assistant' as const, text: Array.from(t.answer!.text).slice(0, GUEST_MAX_LENGTH).join('') },
  ]);
}
