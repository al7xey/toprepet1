import { useEffect, useRef } from 'react';
import { Icon } from './kit';

/** Зелёная галочка по центру экрана; через паузу вызывает onDone (переход дальше или обновление списка). */
export function SuccessOverlay({ title, text, onDone, delay = 1500 }: { title: string; text?: string; onDone: () => void; delay?: number }) {
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; });
  useEffect(() => {
    const timer = window.setTimeout(() => doneRef.current(), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);
  return (
    <output className="trk-success" aria-live="polite">
      <div className="trk-success-card">
        <span className="trk-success-ring" aria-hidden="true"><Icon name="check" /></span>
        <b>{title}</b>
        {text && <span className="muted">{text}</span>}
      </div>
    </output>
  );
}
