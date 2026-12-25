import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSlidingIndicator } from '../ui';
import { DesktopLens } from '../ui/desktop-lens';
import { useLensDrag } from '../ui/lens-drag';

type MenuItem = { label: string; to: string; current?: 'page' | 'location' };

/** Navigation remains a list of links; dragging is an optional shortcut. */
export function CompactMenuLinks({ items, onTap, onDragSelect }: {
  items: MenuItem[];
  onTap: (to:string,event:MouseEvent<HTMLAnchorElement>) => void;
  onDragSelect: (to: string) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const current = items.find(item => item.current)?.to;
  const indicator = useSlidingIndicator(nav, 'a[aria-current]', [current, items.length],true);
  // A short landscape panel may clip earlier rows. Reveal the current one
  // inside the list only, without shifting the underlying page.
  useLayoutEffect(()=>{
    const rail=nav.current,row=rail?.querySelector<HTMLElement>('a[aria-current]');
    if(!rail||!row)return;
    const reveal=()=>{
      const top=row.offsetTop,bottom=top+row.offsetHeight;
      if(top<rail.scrollTop)rail.scrollTop=top;
      else if(bottom>rail.scrollTop+rail.clientHeight)rail.scrollTop=bottom-rail.clientHeight;
    };
    reveal();
    if(!window.ResizeObserver)return;
    const observer=new ResizeObserver(reveal);observer.observe(rail);
    return ()=>observer.disconnect();
  },[current,items.length]);
  const drag = useLensDrag({
    selector: 'a[data-menu-index]', active: '[aria-current]', vertical: true, surfaceRef:lens,
    onSelect: element => {
      const selected = items[Number(element.dataset.menuIndex)];
      if (selected) onDragSelect(selected.to);
    },
  });
  return (
    <nav ref={nav} className="trh-menu-list" aria-label="Меню" style={drag.style ?? indicator}
      data-dragging={drag.dragging ? '' : undefined} {...drag.handlers}>
      <DesktopLens id="public-menu-optics" compact elementRef={lens} />
      <span ref={lens} className="trh-menu-lens" hidden={!indicator && !drag.dragging} aria-hidden="true" />
      {items.map(({ label, to, current: selected }, index) => (
        <Link key={to} to={to} draggable={false} aria-current={selected} data-menu-index={index}
          data-highlight={(drag.dragging ? Number(drag.target?.dataset.menuIndex) === index : !!selected) ? '' : undefined} onClick={event=>onTap(to,event)}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
