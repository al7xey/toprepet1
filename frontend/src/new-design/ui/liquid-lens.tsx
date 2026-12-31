import { useCallback, useId, useLayoutEffect, useRef, type FocusEvent, type PointerEvent } from 'react';
import { DesktopLens } from './desktop-lens';

/**
 * Shared optical Liquid Glass gliding lens for rails, filter bars, topic lists, and dialog rows.
 * - Snaps cleanly in place on first hover/focus (never flies in from 0,0).
 * - Glides smoothly with spring physics between sibling items.
 * - Returns to activeSelector (if present) or fades out in place on leave.
 */
export function useLiquidLens<T extends HTMLElement = HTMLElement>(
  selector: string,
  options?: { activeSelector?: string; activeKey?: unknown; refraction?: boolean | "adaptive" },
) {
  const hostRef = useRef<T>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const visible = useRef(false);
  const current = useRef<HTMLElement | null>(null);
  const snapFrames = useRef<[number, number]>([0, 0]);
  const opticsId = `lg-lens-${useId().replace(/[^a-z0-9_-]/gi, '')}`;
  const activeSelector = options?.activeSelector;

  const moveTo = useCallback((item: HTMLElement | null) => {
    const host = hostRef.current;
    if (!host) return;
    if (!item || !host.contains(item)) {
      cancelAnimationFrame(snapFrames.current[0]);
      cancelAnimationFrame(snapFrames.current[1]);
      host.removeAttribute('data-lens-snap');
      current.current = null;
      host.removeAttribute('data-lens-visible');
      visible.current = false;
      return;
    }
    const hostRect = host.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (!hostRect.width || !itemRect.width || !itemRect.height) return;
    const scaleX = hostRect.width / (host.offsetWidth || hostRect.width) || 1;
    const scaleY = hostRect.height / (host.offsetHeight || hostRect.height) || 1;
    const x = (itemRect.left - hostRect.left) / scaleX + host.scrollLeft - host.clientLeft;
    const y = (itemRect.top - hostRect.top) / scaleY + host.scrollTop - host.clientTop;
    const w = itemRect.width / scaleX;
    const h = itemRect.height / scaleY;
    const entering = !visible.current;
    if (entering) host.setAttribute('data-lens-snap', '');
    current.current = item;
    host.style.setProperty('--lx', `${x}px`);
    host.style.setProperty('--ly', `${y}px`);
    host.style.setProperty('--lw', `${w}px`);
    host.style.setProperty('--lh', `${h}px`);
    host.setAttribute('data-lens-visible', '');
    visible.current = true;
    if (entering) {
      snapFrames.current[0] = requestAnimationFrame(() => {
        snapFrames.current[1] = requestAnimationFrame(() => host.removeAttribute('data-lens-snap'));
      });
    }
  }, []);

  const syncActive = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const active = activeSelector ? host.querySelector<HTMLElement>(activeSelector) : null;
    moveTo(active);
  }, [activeSelector, moveTo]);

  useLayoutEffect(() => {
    syncActive();
    const host = hostRef.current;
    const frames = snapFrames.current;
    if (!host) return;
    const refresh = () => {
      if (current.current && host.contains(current.current)) moveTo(current.current);
      else syncActive();
    };
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refresh);
    ro?.observe(host);
    return () => {
      ro?.disconnect();
      visible.current = false;
      current.current = null;
      cancelAnimationFrame(frames[0]);
      cancelAnimationFrame(frames[1]);
    };
  }, [moveTo, options?.activeKey, syncActive]);

  const onPointerOver = (event: PointerEvent<T>) => {
    if (event.pointerType === 'touch') return;
    const item = (event.target as Element).closest<HTMLElement>(selector);
    if (item && item !== current.current && hostRef.current?.contains(item)) moveTo(item);
  };

  const onPointerLeave = () => {
    const focused = hostRef.current?.querySelector<HTMLElement>(selector + ":focus-visible");
    if (focused) moveTo(focused);
    else syncActive();
  };

  const onFocus = (event: FocusEvent<T>) => {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(selector) : null;
    const host = hostRef.current;
    if (target && target.matches(':focus-visible') && host?.contains(target)) {
      // Browsers may leave a partially visible tab clipped. Scroll only the
      // horizontal rail, before measuring the lens, including under CSS zoom.
      if (host.scrollWidth > host.clientWidth && getComputedStyle(host).overflowX === 'auto') {
        const rail = host.getBoundingClientRect();
        const item = target.getBoundingClientRect();
        const scale = rail.width / host.offsetWidth || 1;
        const inset = 8 * scale;
        if (item.left < rail.left + inset || item.right > rail.right - inset) {
          host.scrollBy({ left: (item.left + item.right - rail.left - rail.right) / (2 * scale), behavior: 'instant' });
        }
      }
      moveTo(target);
    }
  };

  const onBlur = (event: FocusEvent<T>) => {
    const host = hostRef.current;
    if (!host) return;
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return;
    if (!host.matches(':hover')) syncActive();
  };

  return {
    hostProps: {
      ref: hostRef,
      onPointerOver,
      onPointerLeave,
      onFocus,
      onBlur,
    },
    lens: (
      <>
        {options?.refraction && <DesktopLens id={opticsId} elementRef={pillRef} compact={options?.refraction === "adaptive" ? "adaptive" : false} />}
        <span ref={pillRef} className="lg-glide-lens" aria-hidden="true" />
      </>
    ),
  };
}
