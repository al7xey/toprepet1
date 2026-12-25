import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSlidingIndicator } from '../ui';
import { DesktopLens } from '../ui/desktop-lens';

type MenuItem = { label: string; to: string; current?: 'page' | 'location' };
const threshold = 6;

/** Navigation remains a list of links; dragging is an optional shortcut. */
export function CompactMenuLinks({ items, onTap, onDragSelect }: {
  items: MenuItem[];
  onTap: () => void;
  onDragSelect: (to: string) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; offset: number; dragging: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [preview, setPreview] = useState<{ index: number; top: number } | null>(null);
  const current = items.find(item => item.current)?.to;
  const indicator = useSlidingIndicator(nav, 'a[aria-current]', [current, items.length]);
  const links = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLAnchorElement>('a[data-menu-index]'));
  const finish = () => { gesture.current = null; setPreview(null); };
  const cancel = (event: PointerEvent<HTMLElement>) => {
    if (gesture.current?.id === event.pointerId) finish();
  };
  const down = (event: PointerEvent<HTMLElement>) => {
    swallowClick.current = false;
    if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = (event.target as HTMLElement).closest('a[data-menu-index]');
    if (!link) return;
    const bounds = link.getBoundingClientRect();
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: event.clientY - bounds.top, dragging: false };
  };
  const position = (event: PointerEvent<HTMLElement>, offset: number) => {
    const host = event.currentTarget;
    const rows = links(host);
    if (!rows.length) return null;
    const rect = host.getBoundingClientRect();
    const top = event.clientY - rect.top + host.scrollTop - offset;
    const last = rows[rows.length - 1];
    const clampedTop = Math.min(last.offsetTop, Math.max(rows[0].offsetTop, top));
    const center = clampedTop + rows[0].offsetHeight / 2;
    const index = rows.reduce((nearest, row, i) => {
      const distance = Math.abs(row.offsetTop + row.offsetHeight / 2 - center);
      const old = rows[nearest];
      return distance < Math.abs(old.offsetTop + old.offsetHeight / 2 - center) ? i : nearest;
    }, 0);
    return { index, top: clampedTop };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.dragging) {
      const dy = Math.abs(event.clientY - drag.y);
      const dx = Math.abs(event.clientX - drag.x);
      if (dx > threshold && dx > dy) { finish(); return; }
      if (dy < threshold) return;
      drag.dragging = true;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { finish(); return; }
    }
    setPreview(position(event, drag.offset));
  };
  const up = (event: PointerEvent<HTMLElement>) => {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    finish();
    if (!drag.dragging) return; // Normal taps are handled by Link.
    swallowClick.current = true;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) return;
    const choice = position(event, drag.offset);
    if (choice && items[choice.index]) onDragSelect(items[choice.index].to);
  };
  const style = preview ? { ...indicator, '--iy': `${preview.top}px` } as CSSProperties : indicator;
  return (
    <nav ref={nav} className="trh-menu-list" aria-label="Меню" style={style}
      data-dragging={preview ? '' : undefined}
      onPointerDown={down} onPointerMove={move} onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={event => {
        // A touch first captures on the link; transferring capture to the
        // menu bubbles loss from that link, not loss from the drag owner.
        if (event.target === event.currentTarget) cancel(event);
      }}
      onClickCapture={event => {
        if (event.detail && swallowClick.current) { event.preventDefault(); event.stopPropagation(); }
        swallowClick.current = false;
      }}>
      <DesktopLens id="public-menu-optics" compact elementRef={lens} />
      <span ref={lens} className="trh-menu-lens" hidden={!indicator && !preview} aria-hidden="true" />
      {items.map(({ label, to, current: selected }, index) => (
        <Link key={to} to={to} draggable={false} aria-current={selected} data-menu-index={index}
          data-highlight={(preview ? preview.index === index : !!selected) ? '' : undefined} onClick={onTap}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
