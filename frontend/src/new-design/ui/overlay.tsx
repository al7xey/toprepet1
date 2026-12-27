import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icon';
import { Button, FormError, type ButtonVariant } from './kit';
import { createModalLock } from './modal-lock';

const pageLocks = new WeakMap<Document, ReturnType<typeof createModalLock<HTMLElement>>>();
function lockModal(node: HTMLElement) {
  const doc = node.ownerDocument;
  let lock = pageLocks.get(doc);
  if (!lock) {
    lock = createModalLock(
      () => [...doc.body.children].filter((child): child is HTMLElement => child instanceof HTMLElement),
      doc.documentElement.style,
    );
    pageLocks.set(doc, lock);
  }
  return lock(node);
}


/**
 * Модальное окно: на компьютере по центру, на телефоне шторкой снизу. Закрывается по Esc и клику по фону,
 * фокус переносится внутрь и возвращается обратно.
 */
export function Modal({ open, onClose, title, children, footer, formActions, width = 520, className = '', dismissible = true }: {
  open: boolean; onClose: () => void; title: ReactNode; children?: ReactNode;
  width?: number; className?: string; dismissible?: boolean;
} & (
  { footer?: ReactNode; formActions?: never } |
  /** Обычная форма: основное действие раньше выхода. Не для необратимых решений. */
  { footer?: never; formActions: { primary: ReactNode; secondary?: ReactNode } }
)) {
  const titleId = useId();
  const box = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const requestClose = () => { if (dismissible) onClose(); };
  const closeRef = useRef(requestClose);
  useLayoutEffect(() => { closeRef.current = requestClose; });
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const previous = document.activeElement as HTMLElement | null;
    const unlock = lockModal(root.current);
    const focusable = () => [...(box.current?.querySelectorAll<HTMLElement>('a[href],button,input,textarea,select,summary,[contenteditable=true],[tabindex]') ?? [])]
      .filter((node) => node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[inert],[aria-hidden=true]') && node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible');
    const onKey = (e: KeyboardEvent) => {
      if (root.current?.inert || e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); }
      if (e.key !== 'Tab') return;
      const nodes = focusable();
      const first = nodes[0]; const last = nodes.at(-1);
      if (!first) { e.preventDefault(); box.current?.focus(); return; }
      if (e.shiftKey && (document.activeElement === first || !box.current?.contains(document.activeElement))) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !box.current?.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const initialFocus = window.matchMedia('(max-width: 760px)').matches
      ? box.current
      : focusable().find((node) => !node.classList.contains('trk-modal-x')) ?? box.current;
    initialFocus?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      unlock();
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
    };
  }, [open]);
  // на телефоне окно-шторку можно смахнуть вниз: жест начинается, только когда содержимое прокручено до верха
  useEffect(() => {
    const el = box.current;
    if (!open || !dismissible || !el || !window.matchMedia('(max-width: 760px)').matches) return undefined;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let startY = 0;
    let startAt = 0;
    let delta = 0;
    let dragging = false;
    let canDrag = false;
    let closeTimer: number | undefined;
    const scrim = el.parentElement?.querySelector<HTMLElement>('.trk-scrim');
    const restore = () => {
      el.style.transition = '';
      el.style.transform = '';
      if (scrim) { scrim.style.opacity = ''; scrim.style.transition = ''; }
    };
    const onStart = (e: TouchEvent) => {
      if (closeTimer !== undefined) return;
      startY = e.touches[0].clientY; startAt = Date.now(); delta = 0; dragging = false;
      // Long forms scroll their inner .trk-modal-body while the dialog itself
      // stays at scrollTop=0. A downward gesture already underway in scrolled
      // content belongs to that scroll, even if it reaches the top midway.
      const target = e.target instanceof Element ? e.target : null;
      const body = el.querySelector<HTMLElement>('.trk-modal-body');
      let scrolled = el.scrollTop > 1 || (body?.scrollTop ?? 0) > 1;
      for (let node = target; node && node !== el; node = node.parentElement) {
        if (node.scrollTop > 1) { scrolled = true; break; }
      }
      canDrag = e.touches.length === 1 && !scrolled && !target?.closest('input,textarea,select,button,a,[contenteditable]');
    };
    const onMove = (e: TouchEvent) => {
      if (reduceMotion.matches || !canDrag || e.touches.length !== 1 || window.getSelection()?.isCollapsed === false) return;
      const dy = e.touches[0].clientY - startY;
      if (!dragging) { if (dy > 8 && el.scrollTop <= 0) dragging = true; else return; }
      delta = Math.max(0, dy);
      e.preventDefault();
      el.style.transition = 'none';
      el.style.transform = `translateY(${delta}px)`;
      if (scrim) scrim.style.opacity = String(Math.max(0, 1 - delta / 500));
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      const speed = delta / Math.max(Date.now() - startAt, 1);
      if (delta > 110 || speed > 0.6) {
        el.style.transition = 'transform .22s ease-in';
        el.style.transform = 'translateY(105%)';
        if (scrim) { scrim.style.transition = 'opacity .22s'; scrim.style.opacity = '0'; }
        closeTimer = window.setTimeout(() => {
          closeTimer = undefined;
          closeRef.current();
          // A caller can refuse dismissal while a request is in flight.
          restore();
        }, 200);
      } else {
        el.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)';
        el.style.transform = '';
        if (scrim) scrim.style.opacity = '';
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    const onCancel = () => {
      dragging = false;
      canDrag = false;
      restore();
    };
    el.addEventListener('touchcancel', onCancel);
    return () => {
      window.clearTimeout(closeTimer);
      restore();
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    };
  }, [open, dismissible]);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="tr trk-modal-root" ref={root}>
      <div className="trk-scrim" onClick={requestClose} aria-hidden="true" />
      <dialog open tabIndex={-1} className={`trk-modal surf-strong ${className}`} aria-modal="true" aria-labelledby={titleId} ref={box} style={{ maxWidth: width }}>
        <div className="grab trk-grab" aria-hidden="true" />
        <div className="trk-modal-head">
          <h2 id={titleId} className="trk-cardtitle">{title}</h2>
          <button type="button" className="trk-iconbtn trk-modal-x trk-round" onClick={requestClose} disabled={!dismissible} aria-label="Закрыть"><Icon name="x" /></button>
        </div>
        {children && <div className="trk-modal-body">{children}</div>}
        {formActions
        ? <div className="trk-modal-foot trk-form-actions">{formActions.primary}{formActions.secondary}</div>
        : footer && <div className="trk-modal-foot">{footer}</div>}
      </dialog>
    </div>,
    document.body,
  );
}

/** Подтверждение необратимого действия. */
export function ConfirmDialog({ open, onClose, onConfirm, title, text, confirmLabel, variant = 'primary', pending, error }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; text?: ReactNode; confirmLabel: string; variant?: ButtonVariant; pending?: boolean; error?: string | null }) {
  return (
    <Modal open={open} onClose={onClose} dismissible={!pending} title={title} footer={<><Button variant="line" disabled={pending} onClick={onClose}>Не сейчас</Button><Button variant={variant} onClick={onConfirm} loading={pending}>{confirmLabel}</Button></>}>
      {text && <p className="cap">{text}</p>}
      <FormError error={error} />
    </Modal>
  );
}

/* ---------- Уведомления-тосты ---------- */

type ToastTone = 'ok' | 'bad' | 'info';
interface ToastItem { id: number; text: string; tone: ToastTone }
const ToastContext = createContext<(text: string, tone?: ToastTone) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const show = useCallback((text: string, tone: ToastTone = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="trk-toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast surf trk-toast trk-morph-island ${t.tone}`}>
            <Icon name={t.tone === 'bad' ? 'alert' : t.tone === 'info' ? 'info' : 'check'} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
