import { useState } from 'react';
import { Button, Icon } from '../../ui';
import { useLiquidLens } from '../../ui/liquid-lens';

const examples = [
  { part: 15, whole: 240, choices: [24, 36, 48], hint: '10% — это 24, ещё 5% — это 12.' },
  { part: 75, whole: 160, choices: [120, 100, 80], hint: 'Четверть от 160 — это 40. Берём три четверти.' },
  { part: 40, whole: 350, choices: [105, 175, 140], hint: '10% — это 35. Умножаем на четыре.' },
  { part: 25, whole: 480, choices: [96, 120, 160], hint: '25% — это четверть. Делим 480 на четыре.' },
];

export function Practice({ onLearn }: { onLearn: () => void }) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<number>();
  const { part, whole, choices, hint } = examples[index];
  const result = whole * part / 100;
  const lens = useLiquidLens<HTMLFieldSetElement>('button', { activeSelector: '[aria-pressed="true"]', activeKey: answer });
  return (
    <article className="home-bento-card" aria-labelledby="sample-title">
      <div className="sample-task">
        <span className="home-bento-tag"><Icon name="book" size={17} />Математика</span>
        <h3 id="sample-title">Проверьте себя</h3>
        <div className="sample-display">
          <svg viewBox="0 0 112 112" className="sample-ring" aria-hidden="true">
            <g transform="rotate(-90 56 56)" fill="none" stroke="currentColor">
              <circle cx="56" cy="56" r="52" strokeWidth="5" pathLength="100" strokeDasharray=".28 1.72" opacity=".42" />
              <circle cx="56" cy="56" r="43" strokeWidth="8" opacity=".09" />
              <circle className="sample-arc" cx="56" cy="56" r="43" strokeWidth="8" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - part} />
            </g>
            <text x="56" y="63" textAnchor="middle" fill="currentColor">{part}%</text>
          </svg>
          <div>
            <p>Сколько составляет</p>
            <strong id="sample-question" aria-live="polite">{part}% от {whole}?</strong>
          </div>
        </div>
      </div>
      <div className="sample-solve">
        <fieldset {...lens.hostProps} aria-labelledby="sample-question" className="sample-answers lg-glide-host">
          {lens.lens}
          {choices.map(n => <button type="button" key={n} aria-pressed={answer === n} onClick={() => setAnswer(n)}>{n}</button>)}
        </fieldset>
        <output className="sample-note">
          {answer == null ? 'Выберите ответ, чтобы увидеть решение.' : answer === result
            ? <><b>Верно!</b> {hint}</> : <><b>Попробуйте ещё раз.</b> {hint}</>}
        </output>
        <div className="sample-actions">
          <Button size="s" variant="line" onClick={() => { setAnswer(undefined); setIndex((index + 1) % examples.length); }}>Ещё задача</Button>
          <Button size="s" variant="line" to="/learn/math/percent" onClick={onLearn}>К тесту</Button>
        </div>
      </div>
    </article>
  );
}
