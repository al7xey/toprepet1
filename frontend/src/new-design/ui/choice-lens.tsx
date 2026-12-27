import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { useSlidingIndicator } from './motion';

/** One matte selection indicator per group, shared by day, time and calendar choices. */
export function useChoiceLens(selected: unknown, mounted: boolean, _compact: boolean | 'adaptive' = false) {
  const host = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const style = useSlidingIndicator(host, preview === null ? '[data-choice][aria-selected="true"],[data-choice][aria-pressed="true"]' : `[data-choice="${CSS.escape(preview)}"]`, [selected, preview, mounted]);
  const onPointerOver = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    const choice = (event.target as Element).closest<HTMLButtonElement>('button[data-choice]:not(:disabled)');
    setPreview(choice?.dataset.choice ?? null);
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    // Keyboard and assistive activation can select a different item while
    // the pointer remains over the previous one. Do not retain stale hover.
    if (event.detail === 0) setPreview(null);
  };
  return {
    host: { ref: host, style, onPointerOver, onPointerLeave: () => setPreview(null), onClickCapture },
    indicator: <span className="trk-choice-optic" aria-hidden="true" />,
  };
}
