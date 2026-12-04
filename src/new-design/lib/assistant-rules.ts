/**
 * Правила помощника для браузерного мока. Повторяют backend/assistant/rules.py: те же слова, порядок вопросов и объяснение выбора.
 * Языковой модели в браузере нет: ключ GigaChat хранится только на сервере, поэтому мок отвечает по правилам.
 */
import type { CreateRequestInput, Tutor } from '../api/types';

export interface AssistantState {
  subjects?: string[]; goal?: string; level?: string; difficulty?: string; schedule?: string[]; budgetMax?: number;
  awaiting?: string; asked?: string[]; requestId?: string; searching?: boolean;
}
export interface Match { tutorId: string; reasons: string[] }

const SUBJECTS: Record<string, string[]> = {
  'Математика': ['матем', 'алгебр', 'геометр', 'профиль'],
  'Русский язык': ['русск', 'сочинен', 'диктант', 'орфограф', 'изложен'],
  'Английский язык': ['англий', 'english', 'engl', 'разговорн'],
  'Информатика': ['информат', 'python', 'пайтон', 'программир', 'алгоритм'],
  'Физика': ['физик'],
  'Химия': ['хими'],
  'Биология': ['биолог'],
  'История': ['истори'],
  'Обществознание': ['обществ'],
  'Начальные классы': ['начальн', 'первоклас', 'второклас', 'третьеклас', 'четвероклас'],
};
const SCHEDULE: Record<string, string[]> = {
  'Будни утром': ['утр'], 'Будни днём': ['днём', 'днем', 'после обеда'], 'Будни вечером': ['вечер', 'после школ', 'после работ'], 'Выходные': ['выходн', 'суббот', 'воскрес'],
};
const GOALS: [string, string[]][] = [
  ['Подготовка к ЕГЭ', ['егэ']], ['Подготовка к ОГЭ', ['огэ', 'гиа']], ['Олимпиады', ['олимпиад']], ['Домашние задания', ['домашк', 'домашн', 'д/з']],
  ['Разговорная практика', ['разговор', 'говорить', 'языковой барьер']], ['Подтянуть оценки', ['оценк', 'двойк', 'тройк', 'контрольн', 'подтянуть', 'отстаё', 'отстае']], ['Освоить с нуля', ['с нуля', 'начать учить', 'начинаю']],
];
const ORDER = ['subject', 'goal', 'difficulty', 'schedule'] as const;
export const QUESTIONS: Record<string, string> = {
  subject: 'По какому предмету нужны занятия?',
  goal: 'Какая цель: подготовка к экзамену, подтянуть оценки, домашние задания или что-то ещё?',
  difficulty: 'Что вызывает самые большие затруднения? Опишите своими словами, например тему или тип заданий.',
  schedule: 'Когда удобно заниматься: будни утром, днём, вечером или выходные?',
};
export const FORCE = /подбери|покажи|давай\s+анкет|хватит\s+вопрос|сразу\s+подбор/i;

export function extract(text: string, awaiting?: string): Partial<AssistantState> {
  const low = text.toLowerCase();
  const found: Partial<AssistantState> = {};
  const subjects = Object.entries(SUBJECTS).filter(([, keys]) => keys.some((k) => low.includes(k))).map(([name]) => name);
  if (subjects.length) found.subjects = subjects.slice(0, 3);
  const goal = GOALS.find(([, keys]) => keys.some((k) => low.includes(k)));
  if (goal) found.goal = goal[0];
  const grade = /(\d{1,2})\s*[- ]?\s*(?:класс|кл\b)/.exec(low);
  if (grade && +grade[1] >= 1 && +grade[1] <= 11) found.level = `${+grade[1]} класс`;
  else if (low.includes('взросл') || low.includes('для себя')) found.level = 'Взрослый';
  const budget = /(?:до|не больше|максимум|бюджет)\s*(\d[\d\s]{2,6})\s*(?:₽|руб|р\b|тыс)?/.exec(low) ?? /(\d[\d\s]{2,6})\s*(?:₽|руб)/.exec(low);
  if (budget) { const value = parseInt(budget[1].replace(/\s/g, ''), 10); if (value >= 200 && value <= 20000) found.budgetMax = value; }
  const schedule = Object.entries(SCHEDULE).filter(([, keys]) => keys.some((k) => low.includes(k))).map(([name]) => name);
  if (schedule.length) found.schedule = schedule;
  if (awaiting === 'difficulty' && text.trim()) found.difficulty = text.trim().slice(0, 400);
  return found;
}

export function merge(state: AssistantState, found: Partial<AssistantState>): AssistantState {
  const next: AssistantState = { ...state };
  for (const [key, value] of Object.entries(found)) {
    if (key === 'subjects') next.subjects = [...new Set([...(next.subjects ?? []), ...(value as string[])])].slice(0, 3);
    else if (value) (next as Record<string, unknown>)[key] = value;
  }
  return next;
}

export function nextQuestion(state: AssistantState): string | null {
  const have = { subject: !!state.subjects?.length, goal: !!state.goal, difficulty: !!state.difficulty, schedule: !!state.schedule?.length };
  for (const key of ORDER) if (!have[key] && (key === 'subject' || !(state.asked ?? []).includes(key))) return key;
  return null;
}

function score(tutor: Tutor, state: AssistantState): [number, string[]] {
  const reasons: string[] = [];
  let points = 0;
  const wanted = state.subjects ?? [];
  const hit = wanted.filter((s) => tutor.subjects.includes(s));
  if (wanted.length && !hit.length) return [0, []];
  if (hit.length) { points += 10; reasons.push(`Предмет «${hit[0]}» указан в анкете`); }
  const text = [tutor.headline, ...tutor.helpTopics].join(' ').toLowerCase();
  const goal = state.goal ?? '';
  for (const exam of ['ЕГЭ', 'ОГЭ']) if (goal.includes(exam) && text.includes(exam.toLowerCase())) { points += 4; reasons.push(`Готовит к ${exam}, это есть в анкете`); }
  if (goal.toLowerCase().includes('олимпиад') && text.includes('олимпиад')) { points += 4; reasons.push('Готовит к олимпиадам'); }
  if (goal.toLowerCase().includes('разговор') && text.includes('разговор')) { points += 4; reasons.push('Ведёт разговорную практику'); }
  const grade = /^(\d+) класс/.exec(state.level ?? '');
  if (grade) {
    for (const [, lo, hi] of text.matchAll(/(\d{1,2})\s*[–-]\s*(\d{1,2})\s*класс/g)) {
      if (+lo <= +grade[1] && +grade[1] <= +hi) { points += 3; reasons.push(`Работает с учениками ${lo}–${hi} классов`); break; }
    }
  }
  if (state.budgetMax) {
    if (tutor.studentPrice <= state.budgetMax) { points += 3; reasons.push(`Цена ${tutor.studentPrice} ₽ за 60 минут укладывается в бюджет до ${state.budgetMax} ₽`); } else points -= 2;
  }
  if (tutor.rating != null && tutor.rating >= 4.5 && tutor.reviewsCount) { points += 2; reasons.push(`Оценка ${tutor.rating.toFixed(1)} по отзывам учеников`); }
  if (tutor.experience && reasons.length < 3) reasons.push(`Опыт: ${tutor.experience}`);
  return [points, reasons.slice(0, 3)];
}

export function match(state: AssistantState, tutors: Tutor[], limit = 3): Match[] {
  return tutors.map((tutor, index) => ({ tutor, index, result: score(tutor, state) }))
    .filter((x) => x.result[0] > 0)
    .sort((a, b) => b.result[0] - a.result[0] || a.index - b.index)
    .slice(0, limit).map((x) => ({ tutorId: x.tutor.id, reasons: x.result[1] }));
}

export function draftRequest(state: AssistantState): CreateRequestInput | null {
  if (!state.subjects?.length) return null;
  const parts = [state.goal || 'Нужна помощь с предметом'];
  if (state.difficulty) parts.push(`Затруднения: ${state.difficulty}`);
  return { subjects: state.subjects, customSubject: '', goal: state.goal || 'Занятия по предмету', level: state.level ?? '', budgetMax: state.budgetMax ?? null, schedule: state.schedule ?? [], description: parts.join('. ').slice(0, 900) };
}

export function ruleReply(state: AssistantState, matches: Match[], names: Record<string, string>, question: string | null): string {
  if (question) {
    const known = [state.subjects?.length ? state.subjects.join(', ').toLowerCase() : '', state.goal ? state.goal[0].toLowerCase() + state.goal.slice(1) : ''].filter(Boolean);
    return (known.length ? `Записал: ${known.join(', ')}. ` : '') + QUESTIONS[question];
  }
  if (!matches.length) return 'По этим условиям я не нашёл подходящей анкеты. Можно оформить заявку, и репетиторы откликнутся сами, либо изменить условия: предмет или бюджет.';
  return `Подобрал по вашим ответам: ${matches.map((m) => names[m.tutorId]).join(', ')}. Под каждой анкетой написано, почему она подходит. Откройте анкету или запишитесь, а если хотите получить отклики от других репетиторов, создайте заявку.`;
}
