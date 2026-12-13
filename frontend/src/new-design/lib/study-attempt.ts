import { topicPath, type StudyTopic } from '../api/study';

export interface StudyAttempt {
  answers: Record<number, string>;
  checked: boolean;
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
    return { answers, checked: saved.checked === true && Object.keys(answers).length === topic.quiz.length };
  } catch {
    return empty;
  }
}

// Только эта запись истории: ни в URL каталога, ни в новом открытии темы
// не должно быть чужих ответов. Не добавляем шагов навигации на каждый выбор.
export function saveAttempt(topic: StudyTopic, attempt: StudyAttempt) {
  try {
    const state = { ...window.history.state };
    if (Object.keys(attempt.answers).length) state.studyAttempt = { key: attemptKey(topic), ...attempt };
    else delete state.studyAttempt;
    window.history.replaceState(state, '');
  } catch {
    // Без доступа к истории можно по-прежнему пройти тест на этой странице.
  }
}
