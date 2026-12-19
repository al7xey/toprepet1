import type { CSSProperties } from 'react';
import './quiz-score.css';

export function quizPercent(score: number, total: number) {
  return total > 0 && Number.isFinite(total) && Number.isFinite(score)
    ? Math.round(Math.max(0, Math.min(1, score / total)) * 100)
    : 0;
}

/** One readable result, with the same percentage and optional fraction in both study and profile. */
export function QuizScore({ score, total, compact }: { score: number; total: number; compact?: boolean }) {
  const percent = quizPercent(score, total);
  return (
    <span className={`trk-quiz-score${compact ? ' is-compact' : ''}`}
      style={{ '--tr-quiz-score': `${percent}%` } as CSSProperties}>
      <span className="trk-quiz-score-ring"><b>{percent}%</b></span>
      <span className="trk-quiz-score-count" data-score-fraction><span className={compact ? 'trk-sr' : undefined}>Верных ответов: </span>{score} из {total}</span>
    </span>
  );
}
