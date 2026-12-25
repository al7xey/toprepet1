import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { documentScale } from '../../shared/ui/document-scale';

type Box = { x: number; y: number; w: number; h: number };
type Cell = { element: HTMLElement; box: Box; center: number };
type Gesture = { id: number; x: number; y: number; offset: number; moved: boolean };

// PointerEvent coordinates are physical viewport pixels. Under page-wide CSS
// zoom WebKit can expose DOMRect in layout pixels, unlike Chromium. Detect
// that difference from measured geometry, not from the user agent.
export function lensViewportRect(host: HTMLElement) {
  const rect = host.getBoundingClientRect();
  const zoom = documentScale();
  const measured = rect.width / (host.offsetWidth || rect.width || 1);
  const factor = Math.abs(measured - 1) < Math.abs(measured - zoom) ? zoom : 1;
  return { left: rect.left * factor, top: rect.top * factor,
    right: rect.right * factor, bottom: rect.bottom * factor,
    width: rect.width * factor, height: rect.height * factor };
}

/** A single optical surface follows the pointer in layout pixels, regardless of CSS zoom.
 *  Native tap, keyboard click and scrolling outside a vertical active lens are unchanged.
 */
export function useLensDrag({
  selector, active, vertical = false, onSelect, onStart,
}: {
  selector: string; active: string; vertical?: boolean;
  onSelect: (element: HTMLElement) => void; onStart?: () => void;
}) {
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const [preview, setPreview] = useState<{ element: HTMLElement; box: Box } | null>(null);
  const axis = vertical ? 'y' : 'x';
  const size = vertical ? 'h' : 'w';
  const cells = (host: HTMLElement): Cell[] => Array.from(host.querySelectorAll<HTMLElement>(selector))
    .filter(element => !element.matches(':disabled,[aria-disabled="true"]') && element.offsetWidth && element.offsetHeight)
    .map(element => {
      const box = { x: element.offsetLeft, y: element.offsetTop, w: element.offsetWidth, h: element.offsetHeight };
      return { element, box, center: box[axis] + box[size] / 2 };
    });
  const locate = (host: HTMLElement, client: number) => {
    const bounds = lensViewportRect(host);
    const factor = (vertical ? bounds.height / host.offsetHeight : bounds.width / host.offsetWidth) || 1;
    return (client - (vertical ? bounds.top : bounds.left)) / factor +
      (vertical ? host.scrollTop - host.clientTop : host.scrollLeft - host.clientLeft);
  };
  const position = (event: PointerEvent<HTMLElement>, drag: Gesture) => {
    const rows = cells(event.currentTarget).sort((a, b) => a.center - b.center);
    if (!rows.length) return null;
    const center = Math.max(rows[0].center, Math.min(rows[rows.length - 1].center,
      locate(event.currentTarget, vertical ? event.clientY : event.clientX) - drag.offset));
    const next = rows.findIndex(row => row.center >= center);
    const upper = rows[Math.max(0, next)], lower = rows[Math.max(0, next - 1)];
    const fraction = upper.center === lower.center ? 0 : (center - lower.center) / (upper.center - lower.center);
    const lerp = (key: keyof Box) => lower.box[key] + (upper.box[key] - lower.box[key]) * fraction;
    const box = { x: lerp('x'), y: lerp('y'), w: lerp('w'), h: lerp('h') };
    return { element: (fraction > .5 ? upper : lower).element, box };
  };
  const finish = () => { gesture.current = null; setPreview(null); };
  const cancel = (event: PointerEvent<HTMLElement>) => {
    if (gesture.current?.id === event.pointerId) finish();
  };
  const style = preview ? ({
    '--ix': `${preview.box.x}px`, '--iy': `${preview.box.y}px`,
    '--iw': `${preview.box.w}px`, '--ih': `${preview.box.h}px`,
    '--side-drag-y': `${preview.box.y}px`,
  } as CSSProperties) : undefined;

  return {
    dragging: preview !== null, style, target: preview?.element ?? null,
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        swallowClick.current = false;
        const start = (event.target as Element).closest<HTMLElement>(selector);
        if (!start || !event.currentTarget.contains(start)) return;
        // A vertical swipe on another row may be a page/list scroll. Only the
        // selected optical surface captures the gesture on a touchscreen.
        if (vertical && event.pointerType === 'touch' && !start.matches(active)) return;
        const cell = cells(event.currentTarget).find(row => row.element === start);
        if (!cell) return;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
          offset: locate(event.currentTarget, vertical ? event.clientY : event.clientX) - cell.center, moved: false };
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const drag = gesture.current;
        if (!drag || drag.id !== event.pointerId) return;
        const dx = Math.abs(event.clientX - drag.x), dy = Math.abs(event.clientY - drag.y);
        const delta = vertical ? dy : dx, cross = vertical ? dx : dy;
        if (!drag.moved) {
          if (cross > 8 && cross > delta) { finish(); return; }
          if (delta < 8) return;
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { finish(); return; }
          drag.moved = true;
          onStart?.();
        }
        setPreview(position(event, drag));
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => {
        const drag = gesture.current;
        if (!drag || drag.id !== event.pointerId) return;
        finish();
        if (!drag.moved) return;
        swallowClick.current = true;
        const bounds = lensViewportRect(event.currentTarget);
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
        const choice = position(event, drag);
        if (choice) onSelect(choice.element);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => {
        // Implicit touch capture transfers from the button to the rail.
        if (event.target === event.currentTarget) cancel(event);
      },
      onPointerLeave: () => { if (!gesture.current?.moved) finish(); },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (!swallowClick.current || event.detail === 0) return;
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
