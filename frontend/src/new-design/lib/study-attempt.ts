import { topicPath, type StudyTopic } from '../api/study';

export interface StudyAttempt {
  answers: Record<number, string>;
  checked: boolean;
  step?: number;
}

// Та же ссылка может вести к обновлённому тесту. Номера вариантов имеют
// смысл только в прежней редакции; сам текст вопросов в историю не копируем.
export function attemptKey(topic: StudyTopic) {
  const text = JSON.stringify(topic.quiz.map((q) => [q.prompt, q.options, q.correct]));
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return topicPath(topic) + ':' + hash;
}

export function readAttempt(topic: StudyTopic): StudyAttempt {
  const empty = { answers: {}, checked: false };
  if (typeof window === 'undefined') return empty;
  try {
    const saved = window.history.state?.studyAttempt;
    if (saved?.key !== attemptKey(topic)) return empty;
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
    return { answers, checked, ...(step === undefined ? {} : { step }) };
  } catch {
    return empty;
  }
}

// Только эта запись истории: ни в URL каталога, ни в новом открытии темы
// не должно быть чужих ответов. Храним номер вопроса без дополнительных переходов браузера.
export function saveAttempt(topic: StudyTopic, attempt: StudyAttempt) {
  try {
    const state = { ...window.history.state };
    if (Object.keys(attempt.answers).length || (attempt.step ?? 0) > 0) state.studyAttempt = { key: attemptKey(topic), ...attempt };
    else delete state.studyAttempt;
    window.history.replaceState(state, '');
  } catch {
    // Без доступа к истории можно по-прежнему пройти тест на этой странице.
  }
}
