import { topicPath, type StudyTopic } from '../api/study';

export interface StudyAttempt {
  answers: Record<number, string>;
  checked: boolean;
  step?: number;
  recorded?: true;
  attemptId?:string;
}

// Та же ссылка может вести к обновлённому тесту. Номера вариантов имеют
// смысл только в прежней редакции; сам текст вопросов в историю не копируем.
export function attemptKey(topic: StudyTopic) {
  const text = JSON.stringify(topic.quiz.map((q) => [q.prompt, q.options, q.correct]));
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return topicPath(topic) + ':' + hash;
}

export function readAttempt(topic: StudyTopic, owner: string | null = null): StudyAttempt {
  const empty = { answers: {}, checked: false };
  if (typeof window === 'undefined') return empty;
  try {
    const saved = window.history.state?.studyAttempt ?? window.history.state?.usr?.confirmedStudyAttempt;
    if (saved?.key !== attemptKey(topic) || saved.owner !== owner) return empty;
    const answers: Record<number, string> = {};
    for (const [i, choice] of Object.entries(saved.answers)) {
      const index = Number(i);
      if (String(index) !== i || typeof choice !== 'string') return empty;
      if (!topic.quiz[index]?.options.some((_, j) => String(j) === choice)) return empty;
      answers[index] = choice;
    }
    const step = Number.isInteger(saved.step) && saved.step > 0 && saved.step < topic.quiz.length
      ? (saved.step as number) : undefined;
    const checked = saved.checked === true && topic.quiz.length > 0 && Object.keys(answers).length === topic.quiz.length;
    return { answers, checked, ...(checked&&typeof saved.attemptId==='string'&&/^[0-9a-f-]{36}$/i.test(saved.attemptId)?{attemptId:saved.attemptId}:{}), ...(step === undefined ? {} : { step }),
      ...(checked && owner !== null && saved.recorded === true ? { recorded: true as const } : {}) };
  } catch {
    return empty;
  }
}

// Только эта запись истории: ни в URL каталога, ни в новом открытии темы
// не должно быть чужих ответов. Храним номер вопроса без дополнительных переходов браузера.
export function saveAttempt(topic: StudyTopic, attempt: StudyAttempt, owner: string | null = null, routeKey?: string) {
  try {
    const state = { ...window.history.state };
    // The result request can finish after the learner leaves this entry.
    if (routeKey !== undefined && (state.key ?? 'default') !== routeKey) return;
    if (Object.keys(attempt.answers).length || (attempt.step ?? 0) > 0) state.studyAttempt = { key: attemptKey(topic), owner, ...attempt };
    else delete state.studyAttempt;
    if (state.usr?.confirmedStudyAttempt) {state.usr={...state.usr};delete state.usr.confirmedStudyAttempt;}
    window.history.replaceState(state, '');
  } catch {
    // Без доступа к истории можно по-прежнему пройти тест на этой странице.
  }
}
