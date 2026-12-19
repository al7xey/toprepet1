import { useId, useRef, useState, type PointerEvent } from 'react';
import { DesktopLens } from './desktop-lens';
import { useSlidingIndicator } from './motion';

/** One optical surface per group, shared by day, time and calendar choices. */
export function useChoiceLens(selected: unknown, mounted: boolean) {
  const host = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const id = `choice-optics-${useId().replace(/[^a-z0-9_-]/gi, '')}`;
  const [preview, setPreview] = useState<string | null>(null);
  const style = useSlidingIndicator(host, preview === null ? '[data-choice][aria-selected="true"],[data-choice][aria-pressed="true"]' : `[data-choice="${CSS.escape(preview)}"]`, [selected, preview, mounted]);
  const onPointerOver = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    const choice = (event.target as Element).closest<HTMLButtonElement>('button[data-choice]:not(:disabled)');
    setPreview(choice?.dataset.choice ?? null);
  };
  return {
    host: { ref: host, style, onPointerOver, onPointerLeave: () => setPreview(null) },
    indicator: <><span className="trk-choice-optic" ref={lens} aria-hidden="true" /><DesktopLens id={id} elementRef={lens} /></>,
  };
}
