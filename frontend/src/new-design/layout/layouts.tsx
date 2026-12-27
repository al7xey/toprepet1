import { documentScale } from '@/shared/ui/document-scale';
import { DesktopLens } from '../ui/desktop-lens';
import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useMutation, useQuery, type Query } from '../api/hooks';
import { homeFor, useSession } from '../api/session';
import type { Conversation, Notification, Role } from '../api/types';
import { Avatar, BrandMark, Button, FormError, Icon, IconButton, UnreadBadge, SearchField, ShellHeaderActions, ShellMenuEntry, useSlidingIndicator, useDropdownRef } from '../ui';
import PublicHeaderGlass from './public-header-glass';
import { CompactMenuLinks } from './compact-menu-links';
import { guardReleaseClick,useLensDrag } from '../ui/lens-drag';
import './private.css';
import './menu-glass.css';
import './dock-telegram.css';
import {useRouteShell, type PageLayoutOptions} from './route-shell-context';
import {usePolling} from '../lib/usePolling';

export const ShellUnreadNotifications = createContext(0);

const cx = (...p: (string | false | undefined)[]) => p.filter(Boolean).join(' ');

const DRAG_PX = 7;
const MOVE_MS = 440;

// Keep the indicator position across route layouts that remount the tab bar.
let lastPill: { left: number; cellWidth: number; tabs: string } | null = null;

/** Положение и ширина каждого пункта относительно внутреннего края панели. Берём из вёрстки, поэтому слева и справа всё симметрично. */
function cellsOf(host: HTMLElement) {
  // На 320 px шаг равен 69,5 px. Целые offsetLeft/offsetWidth сдвигали последний пункт на 2 px.
  const rect = host.getBoundingClientRect();
  if (!rect.width || !host.offsetWidth) return [];
  const scale = rect.width / host.offsetWidth;
  return Array.from(host.querySelectorAll<HTMLElement>('a.tab'), (tab) => {
    const bounds = tab.getBoundingClientRect();
    return { left: (bounds.left - rect.left) / scale - host.clientLeft, width: bounds.width / scale };
  });
}

/** Нижняя панель с плавно перемещающейся подложкой. При горизонтальном жесте он следует за пальцем, вкладка открывается при отпускании. */
function TabBar({ tabs }: { tabs: NavItem[] }) {
  const { pathname } = useLocation();
  const { user } = useSession();
  const navigate = useNavigate();
  const bar = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const gesture = useRef<{ id: number; x: number; y:number; offset: number; moved: boolean; bounds: DOMRect; scale:number; cells: ReturnType<typeof cellsOf>; next:number; frame:number } | null>(null);
  const motion = useRef<{ animation: Animation; dest: number; width: number } | null>(null);
  const swallowClick = useRef(false);
  const clickGuard = useRef<ReturnType<typeof setTimeout>|null>(null);
  const placed = useRef(false);
  const [width, setWidth] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null); // пункт под пальцем: подсвечивает значок
  const tabSet = tabs.map((tab) => tab.to).join('|');
  const target = currentSection(tabs, pathname);
  const shown = dragIndex ?? target;
  useLayoutEffect(()=>{
    const active=gesture.current;
    if(!active)return;
    if(active.frame)cancelAnimationFrame(active.frame);
    gesture.current=null;
    bar.current?.removeAttribute('data-dragging');
    setDragIndex(null);
  },[pathname]);

  // палец в долях пункта: 0 — первый пункт, n−1 — последний
  const posAt = (clientX: number, { bounds, cells, scale }: NonNullable<typeof gesture.current>) => {
    if (cells.length < 2) return 0;
    const x = (clientX - bounds.left) / scale - (bar.current?.clientLeft??0);
    const step = cells[1].left - cells[0].left;
    return Math.min(Math.max((x - cells[0].left - cells[0].width / 2) / step, 0), cells.length - 1);
  };
  const leftOf = (cells: { left: number }[], pos: number) => cells[0].left + pos * (cells.length > 1 ? cells[1].left - cells[0].left : 0);

  const glide = useCallback((dest: number, w: number) => {
    const el = pill.current;
    const host = bar.current;
    if (!el || !host || w <= 0) return;
    if (motion.current?.dest === dest && motion.current.width === w) return;
    const bounds = placed.current && Math.abs(parseFloat(el.style.width) - w) < .1 ? el.getBoundingClientRect() : null;
    const previous = !placed.current && lastPill?.tabs === tabSet && Math.abs(lastPill.cellWidth - w) < .1 ? lastPill : null;
    const live = bounds ? (bounds.left - host.getBoundingClientRect().left) / (host.getBoundingClientRect().width / host.offsetWidth) - host.clientLeft : previous?.left ?? dest;
    const at = (left: number) => ({ transform: `translateX(${left}px)` });
    motion.current?.animation.cancel();
    motion.current = null;
    el.style.width = `${w}px`;
    el.style.transform = at(dest).transform;
    placed.current = true;
    lastPill = { left: dest, cellWidth: w, tabs: tabSet };
    if (Math.abs(live - dest) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dist = Math.abs(dest - live);
    const duration = Math.round(Math.min(MOVE_MS, 300 + dist * .6));
    const anim = el.animate([at(live),at(dest)],{duration:Math.min(duration,360),easing:'cubic-bezier(.22,.65,.25,1)',fill:'both'});
    motion.current={animation:anim,dest,width:w};
    lastPill={left:live,cellWidth:w,tabs:tabSet};
    anim.onfinish=()=>{
      if(motion.current?.animation!==anim)return;
      motion.current=null;anim.cancel();lastPill={left:dest,cellWidth:w,tabs:tabSet};
    };
  }, [tabSet]);

  useLayoutEffect(() => () => {
    // A route can replay layout effects before its replacement paints.
    // After cancelling WAAPI the inline transform is the destination, not the
    // last visible position. Resume from lastPill on the replacement mount.
    const el=pill.current,host=bar.current;
    if(el?.isConnected&&host?.isConnected&&placed.current){
      const rect=host.getBoundingClientRect(),width=parseFloat(el.style.width);
      if(rect.width&&width)lastPill={left:(el.getBoundingClientRect().left-rect.left)/(rect.width/host.offsetWidth)-host.clientLeft,cellWidth:width,tabs:tabSet};
    }
    motion.current?.animation.cancel();
    motion.current = null;
    placed.current = false;
  }, [tabSet]);
  // пилюля идёт за пальцем без анимации и без перерисовки страницы
  const follow = (pos: number, cells: ReturnType<typeof cellsOf>) => {
    const el = pill.current;
    if (!el || !cells.length) return;
    motion.current?.animation.cancel();
    motion.current = null;
    const left = leftOf(cells, pos);
    const width=`${cells[0].width}px`;
    if(el.style.width!==width)el.style.width=width;
    el.style.transform = `translate3d(${left}px,0,0)`;
    placed.current = true;
    lastPill = { left, cellWidth: cells[0].width, tabs: tabSet };
  };

  const finish = () => {
    if(gesture.current?.frame)cancelAnimationFrame(gesture.current.frame);
    gesture.current=null;bar.current?.removeAttribute('data-dragging');setDragIndex(null);
  };
  const consumeRelease = () => {
    swallowClick.current=true;
    if(bar.current)guardReleaseClick(bar.current.ownerDocument);
    if(clickGuard.current)clearTimeout(clickGuard.current);
    clickGuard.current=setTimeout(()=>{swallowClick.current=false},500);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if(clickGuard.current)clearTimeout(clickGuard.current);
    swallowClick.current=false;
    const host = bar.current;
    if (!host) return;
    const cells = cellsOf(host);
    if (!cells.length) return;
    const bounds=host.getBoundingClientRect(),scale=bounds.width/(host.offsetWidth||1)||1;
    const active = {id:e.pointerId,x:e.clientX,y:e.clientY,offset:0,moved:false,bounds,scale,cells,next:e.clientX,frame:0};
    gesture.current=active;
    const index=Math.round(posAt(e.clientX,active));
    active.offset=e.clientX-bounds.left-(cells[index].left+cells[index].width/2+host.clientLeft)*scale;
    setDragIndex(target>=0?target:index);
  };
  const onPointerMove = (e: PointerEvent) => {
    const g=gesture.current;
    if(g?.id!==e.pointerId)return;
    const dx=Math.abs(e.clientX-g.x),dy=Math.abs(e.clientY-g.y);
    if(!g.moved){
      if(dy>DRAG_PX&&dy>dx){finish();consumeRelease();return}
      if(dx<=DRAG_PX)return;
      try{bar.current?.setPointerCapture(e.pointerId)}catch{finish();return}
      g.moved=true;bar.current?.setAttribute('data-dragging','');
    }
    g.next=e.clientX;
    if(g.frame)return;
    g.frame=requestAnimationFrame(()=>{
      if(gesture.current!==g)return;
      g.frame=0;const pos=posAt(g.next-g.offset,g);
      follow(pos,g.cells);
      setDragIndex(previous=>previous===Math.round(pos)?previous:Math.round(pos));
    });
  };
  const onPointerUp = (e: PointerEvent) => {
    const g=gesture.current;
    if(g?.id!==e.pointerId)return;
    if(!g.moved){finish();return} // native click, including keyboard/assistive entry
    const inside=e.clientX>=g.bounds.left&&e.clientX<=g.bounds.right&&e.clientY>=g.bounds.top&&e.clientY<=g.bounds.bottom;
    const pos=posAt(e.clientX-g.offset,g),index=Math.round(pos);
    if(inside)follow(pos,g.cells);
    finish();consumeRelease();e.preventDefault();
    const cells=bar.current?cellsOf(bar.current):[];
    const next=inside?index:target;
    if(cells[next])glide(cells[next].left,cells[next].width);
    if(inside&&tabs[index]&&pathname!==tabs[index].to)void navigate(tabs[index].entry??tabs[index].to);
  };
  const onCancel = (e: PointerEvent) => {
    if (gesture.current?.id !== e.pointerId) return;
    if(gesture.current.moved)consumeRelease();
    finish();
    const cells = bar.current ? cellsOf(bar.current) : [];
    if (cells[target]) glide(cells[target].left, cells[target].width);
  };
  // обработчики вешаем на элемент в эффекте: nav сам по себе не интерактивен
  useEffect(() => {
    const el = bar.current;
    if (!el) return undefined;
    const onContext = (e: Event) => e.preventDefault();
    const onClick = (e: Event) => { if (swallowClick.current && (e as MouseEvent).detail!==0) {e.preventDefault();e.stopImmediatePropagation();swallowClick.current=false;} };
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    // Touch starts with implicit capture on a link. Transferring it to the
    // dock emits a bubbled lostpointercapture from that link; only loss of
    // the dock's own capture ends the drag.
    const onLostCapture=(event:PointerEvent)=>{if(event.target===el)onCancel(event)};
    const onLeave=(event:PointerEvent)=>{if(!gesture.current?.moved)onCancel(event)};
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onLostCapture);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('contextmenu', onContext);
    el.addEventListener('click', onClick, true);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onLostCapture);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('contextmenu', onContext);
      el.removeEventListener('click', onClick, true);
    };
  });
  // ширина панели меняется при повороте телефона
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // в покое пилюля стоит на выбранном пункте; пока палец на панели, её ведёт жест
  useLayoutEffect(() => {
    const host = bar.current;
    if (!host || target < 0 || gesture.current) return;
    const cells = cellsOf(host);
    if (cells.length) glide(leftOf(cells, target), cells[0].width);
  }, [target, width, glide]);

  return (
    <nav ref={bar} className={cx('tabbar trk-tabbar telegram-dock', tabs.length === 5 && 'five', dragIndex !== null && 'press')} aria-label="Разделы" style={{ '--n': tabs.length } as CSSProperties}>
      <DesktopLens id="compact-dock-optics" compact elementRef={pill} />
      <span ref={pill} className="tabpill" hidden={shown < 0} aria-hidden="true" />
      {tabs.map((t, i) => (
        <Link key={t.to} to={t.entry ?? t.to} draggable={false} aria-current={i === target ? 'page' : undefined} aria-label={t.label+(t.badge&&t.icon!=='user'?', непрочитанных: '+t.badge:'')} aria-description={t.icon==='user'&&t.badge ? 'Непрочитанных уведомлений: '+t.badge : undefined} title={t.label} className={cx('tab', i === shown && 'cur')}>
          {t.icon === 'user' && user ? <Avatar name={user.name} photo={user.photo} size={28} /> : <Icon name={t.icon} />}
          <UnreadBadge count={t.badge ?? 0} className="dot dock-count" />
          <span className="trk-sr">{t.label}{t.badge&&t.icon!=='user' ? `, непрочитанных: ${t.badge}` : ''}</span>
        </Link>
      ))}
    </nav>
  );
}

function Logo() {
  return <Link className="logo" to="/" aria-label="TopRepet, главная"><BrandMark className="logo-mark" />toprepet</Link>;
}

function Footer() {
  return (
    <footer className="foot">
      <div className="g8 u-align-start">
        <Logo />

        <p className="muted sm">© 2026 TopRepet</p>
      </div>
      <nav aria-label="Ссылки в подвале">
        <Link to="/teachers">Репетиторы</Link>
        <Link to="/learn">Тесты</Link>
        <Link to="/help">Помощь</Link>
        <Link to="/pricing">Тарифы</Link>
        <Link to="/legal/">Документы</Link>
      </nav>
    </footer>
  );
}

const PUBLIC_NAV = [
  { label: 'Главная', to: '/' },
  { label: 'Репетиторы', to: '/teachers' },
  { label: 'ИИ-помощник', to: '/assistant', assistant: true },
  { label: 'Тесты', to: '/learn' },
] as const;

function publicMenuCurrent(pathname: string, destination: string) {
  const clean = (path: string) => path.replace(/\/+$/, '') || '/';
  const page = clean(pathname);
  const target = clean(destination);
  if (page === target) return 'page';
  if (target !== '/' && page.startsWith(`${target}/`)) return 'location';
  return undefined;
}

/** Поиск в шапке на компьютере вместо меню: ведёт в каталог с запросом. */
function HeaderSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  return (
    <search className="trh-hsearch">
      <SearchField value={query} onChange={setQuery} label="Поиск репетитора" placeholder="Найти репетитора"
        onSubmit={(value) => { void navigate(value ? `/teachers?query=${encodeURIComponent(value)}` : '/teachers'); }} />
    </search>
  );
}

/** Правая часть шапки: войти/регистрация или вход в кабинет. */
function SessionActions({ block, onClick }: { block?: boolean; onClick?: () => void }) {
  const { user } = useSession();
  if (user) {
    return <Button to={homeFor(user.role)} size={block ? 'lg' : 's'} block={block} onClick={onClick}>{user.role === 'admin' ? 'Админка' : 'Кабинет'}</Button>;
  }
  return <Button size={block ? 'lg' : 's'} block={block} to="/login" onClick={onClick}>Войти</Button>;
}

/** Публичные страницы: стеклянная шапка с мобильной панелью меню, контент и подвал. */
export function PublicFrame({ children, tight, bareMobile, narrow, hideSignIn }: { children: ReactNode; tight?: boolean; bareMobile?: boolean; narrow?: boolean; hideSignIn?: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, checking, error } = useSession();
  // меню закрывается само при переходе: открытым оно считается только на той странице, где его открыли
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const [pointerFocus, setPointerFocus] = useState(false);
  useEffect(() => {
    if (!pointerFocus) return;
    // Tab can arrive from outside the header after a pointer dismissal.
    const reset = () => setPointerFocus(false);
    document.addEventListener('keydown', reset, { capture: true, once: true });
    return () => document.removeEventListener('keydown', reset, true);
  }, [pointerFocus]);
  const menu = menuAt === pathname;
  const setMenu = (open: boolean) => setMenuAt(open ? pathname : null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuDialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const catalog = /^\/teachers\/?$/.test(pathname);
  const publicSections = PUBLIC_NAV.filter(section => !('assistant' in section) || user?.role !== 'tutor');
  const headerSections = publicSections.filter(({to}) => to !== '/');
  const publicNav = useRef<HTMLElement>(null);
  const publicPill = useRef<HTMLSpanElement>(null);
  const hadPublicPill = useRef(false);
  const [publicPreview, setPublicPreview] = useState<string | null>(null);
  const [publicRoute,setPublicRoute]=useState(pathname);
  if(publicRoute!==pathname){setPublicRoute(pathname);setPublicPreview(null);setMenuAt(null);}
  const publicIndicator = useSlidingIndicator(
    publicNav,
    publicPreview === null ? 'a[aria-current]' : 'a[data-preview]',
    [pathname, publicPreview, user?.role],
  );
  const publicDrag = useLensDrag({
    selector: 'a[data-label]', active: '[aria-current]',
    onStart: () => setPublicPreview(null),
    onSelect: element => element.click(),
  });
  const publicPillStyle = publicDrag.style ?? publicIndicator;
  useLayoutEffect(() => {
    const nav = publicNav.current;
    if (!nav) return;
    if (!publicPillStyle) {
      nav.removeAttribute('data-pill-visible');
      hadPublicPill.current = false;
      return;
    }
    const entering = !hadPublicPill.current;
    if (entering) nav.setAttribute('data-pill-snap', '');
    for (const key of ['--ix', '--iy', '--iw', '--ih'] as const) {
      const value = (publicPillStyle as Record<string, string | undefined>)[key];
      if (value) nav.style.setProperty(key, value);
    }
    nav.setAttribute('data-pill-visible', '');
    hadPublicPill.current = true;
    if (!entering) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => nav.removeAttribute('data-pill-snap'));
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [publicPillStyle]);
  const glassHome = pathname === '/' && !checking && error === null && !user && !menu;
  const closeMenu = useCallback((restoreFocus = true) => {
    menuDialog.current?.close();
    setMenuAt(null);
    if (restoreFocus) menuButton.current?.focus({ preventScroll: true });
  }, []);
  const focusCatalogSearch = () => {
    if (menu) closeMenu(false);
    const search = document.querySelector<HTMLElement>('main .trh-catalog-search');
    const input = search?.querySelector('input');
    search?.scrollIntoView({ block: 'start', behavior: 'instant' });
    input?.focus({ preventScroll: true });
  };
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = header.current;
    if (!bar) return;
    const update = () => bar.toggleAttribute('data-scrolled', window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, {passive:true});
    return () => window.removeEventListener('scroll', update);
  }, [pathname,user?.role]);
  const headerSlot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element || !headerSlot.current) return;
    const update = () => {
      const slot = headerSlot.current;
      if (!slot) return;
      // offsetHeight is in layout pixels in both engines. WebKit already
      // compensates viewport units for document zoom, whereas Chromium does not.
      // Measure the viewport once here instead of dividing an adjusted vh/vw twice.
      const scale = documentScale();
      slot.style.height = `${element.offsetHeight}px`;
      const page = slot.parentElement;
      page?.style.setProperty('--tr-public-viewport-height', `${window.innerHeight / scale}px`);
      page?.style.setProperty('--tr-public-viewport-width', `${window.innerWidth}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    return () => { observer.disconnect(); window.removeEventListener('resize', update); };
  }, [pathname, user?.role]);
  useLayoutEffect(() => {
    if (!menu || !menuDialog.current) return;
    const dialog = menuDialog.current;
    const compact = window.matchMedia('(max-width: 960px)');
    // This is a navigation disclosure, not a blocking workflow: page scroll,
    // keyboard traversal and the underlying content remain available.
    const closeOnDesktop = () => { if (!compact.matches) setMenuAt(null); };
    if (!compact.matches) { closeOnDesktop(); return; }
    dialog.show();
    // The menu floats above the unchanged document. No reserved panel space,
    // no scroll lock and no change to the reader's scroll position.
    closeButton.current?.focus({ preventScroll: true });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog:modal')) return;
      event.preventDefault();
      closeMenu();
    };
    // A scroll gesture never emits a click. Outside links keep their native action.
    const onOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target) && !menuButton.current?.contains(event.target))
        closeMenu(false);
    };
    document.addEventListener('keydown', onEscape);
    document.addEventListener('click', onOutsideClick);
    compact.addEventListener('change', closeOnDesktop);
    return () => {
      compact.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('keydown', onEscape);
      document.removeEventListener('click', onOutsideClick);
      dialog.close();
    };
  }, [menu, closeMenu]);
  return (
    <>
      <div className={cx('wash trh-page', tight && 'trh-tight', bareMobile && 'trh-bare')}
        data-pointer-focus={pointerFocus ? '' : undefined} onPointerDownCapture={() => setPointerFocus(true)}>
        <div ref={headerSlot} className="trh-public-nav-slot">
          <DesktopLens id="nav-optics" target=".trh-public-nav > .hdr" />
          <div className="trh-public-nav">
            <header ref={header} className={cx('hdr surf trh-hdr', glassHome && 'trh-glass-home')}>
              {glassHome && <PublicHeaderGlass />}
              <Logo />
              {!catalog && pathname !== '/' && <HeaderSearch />}
              <nav
                ref={publicNav}
                data-dragging={publicDrag.dragging ? '' : undefined}
                {...publicDrag.handlers}
                className={cx('sky-links has-nav-pill', pathname !== '/' && 'pearl-nav', pathname === '/' && 'home-nav')}
                aria-label="Разделы сайта"
                onPointerDown={(event) => {
                  if (event.target instanceof Element && event.target.closest('a[data-label]')) {
                    publicDrag.handlers.onPointerDown(event);
                  }
                }}
                onPointerLeave={() => { setPublicPreview(null); publicDrag.handlers.onPointerLeave(); }}
              >
                <DesktopLens id="public-nav-pill-optics" elementRef={publicPill} />
                <span ref={publicPill} className="sky-nav-pill" aria-hidden="true" />
                {headerSections.map(({label, to}) => (
                  <Link
                    key={to}
                    to={to}
                    draggable={false}
                    data-label={label}
                    data-drag-handle=""
                    data-preview={publicPreview === to ? '' : undefined}
                    aria-current={publicMenuCurrent(pathname, to)}
                    onPointerEnter={event => {
                      if (event.pointerType === 'mouse' && !publicDrag.dragging) setPublicPreview(to);
                    }}
                    onFocus={event => {
                      if (event.currentTarget.matches(':focus-visible')) setPublicPreview(to);
                    }}
                    onBlur={event => {
                      if (!event.currentTarget.closest('nav')?.matches(':hover')) setPublicPreview(null);
                    }}
                  ><span>{label}</span></Link>
                ))}
              </nav>
              {!hideSignIn && <span className="fr trh-actions">
                  <SessionActions />
                </span>}
              <button ref={menuButton} type="button" className="btn btn-icon trh-burger" aria-label="Открыть меню" aria-haspopup="dialog" aria-expanded={menu} aria-controls={menu ? 'public-menu' : undefined} onClick={event => { setPointerFocus(event.detail > 0); setMenu(true); }}><Icon name="menu" /></button>
            </header>
            {menu && (
              <dialog id="public-menu" ref={menuDialog} className="trh-menu-frame" aria-label="Меню сайта"
                onCancel={(event) => { event.preventDefault(); closeMenu(); }}>
                <button ref={closeButton} type="button" className="btn btn-icon trh-menu-close" aria-label="Закрыть меню" onClick={() => closeMenu()}><Icon name="x" /></button>
                <div className="trh-menu">
                  <CompactMenuLinks
                    items={publicSections.map(({ label, to }) => ({ label, to, current: publicMenuCurrent(pathname, to) }))}
                    onTap={(to,event) => {
                      // Tapping the already-current catalogue section is the
                      // single mobile way back to its live search. Keep URL
                      // filters and unsent input, and let modified links work.
                      if(catalog&&to==='/teachers'&&event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){
                        event.preventDefault();focusCatalogSearch();
                      }else closeMenu(false);
                    }}
                    onDragSelect={to => {
                      const samePage = (pathname.replace(/\/+$/, '') || '/') === to;
                      closeMenu(samePage);
                      if (!samePage) void navigate(to);
                    }} />
                  {!hideSignIn && <div className="g10 u-mt-auto"><SessionActions block onClick={() => closeMenu(false)} /></div>}
                </div>
              </dialog>
            )}
          </div>
        </div>
        <main id="main" tabIndex={-1} className={cx('trh-main', narrow && 'trk-narrow')} onFocusCapture={event => revealBelowHeader(event, header.current)}>{children}</main>
        <Footer />
      </div>
    </>
  );
}

/** A route may declare its existing layout settings without mounting another
 * main or another navigation. Registration owns only current path metadata;
 * stable provider identity stays outside the lazy route boundary. */
function ShellPage({children,narrow,tight,bareMobile,hideSignIn,chat,notificationList,conversationList}:PageLayoutOptions&{children:ReactNode}) {
  const shell=useRouteShell();
  const path=shell?.pathname, publish=shell?.publish;
  const noteData=notificationList?.data, noteReload=notificationList?.reload;
  const chatData=conversationList?.data, chatReload=conversationList?.reload;
  useLayoutEffect(()=>{
    if(path&&publish)publish(path,{narrow,tight,bareMobile,hideSignIn,chat,notificationList:noteReload?{data:noteData,reload:noteReload}:undefined,conversationList:chatReload?{data:chatData,reload:chatReload}:undefined});
  },[path,publish,narrow,tight,bareMobile,hideSignIn,chat,noteData,noteReload,chatData,chatReload]);
  return <>{children}</>;
}

export function PublicLayout(props:PageLayoutOptions&{children:ReactNode}){
  const shell=useRouteShell();
  const {pathname}=useLocation();
  const {user}=useSession();
  if(user&&user.role!=='admin'&&/^\/(teachers|help|requests|learn)(\/|$)/.test(pathname))
    return <AppLayout role={user.role}>{props.children}</AppLayout>;
  return shell?.kind==='public'
    ? <ShellPage {...props}/>
    : <PublicFrame {...props}/>;
}

/** Вход, регистрация, восстановление: публичная шапка и узкая колонка по центру. */
export function AuthLayout({ children, hideSignIn }: { children: ReactNode; hideSignIn?: boolean }) {
  return <PublicLayout tight narrow hideSignIn={hideSignIn}>{children}</PublicLayout>;
}

interface NavItem { entry?: string; label: string; to: string; icon: string; badge?: number; /** Другие адреса, которые подсвечивают этот пункт. */ also?: string[] }

// The most specific path wins: /me/chats/assistant belongs to the assistant, not both links.
function currentSection(items: NavItem[], path: string) {
  let index = -1;
  let length = 0;
  items.forEach((item, i) => {
    for (const to of [item.to, ...(item.also ?? [])]) {
      if (to.length > length && (path === to || path.startsWith(`${to}/`))) {
        index = i;
        length = to.length;
      }
    }
  });
  return index;
}

function useCounters(role: Role, notificationList?: Pick<Query<Notification[]>, 'data'|'reload'>, conversationList?: Pick<Query<Conversation[]>, 'data'|'reload'>) {
  const { user } = useSession();
  const { pathname } = useLocation();
  // The permanent frame can mount before the lazy notification screen registers
  // its list. Do not start a competing GET there (it can consume a failed read
  // before the screen can show its retry). Pause by route, not by registration,
  // retaining the same user's last known count until the screen supplies data.
  const ownsNotes = pathname.replace(/\/+$/, '') === (role === 'tutor' ? '/tutor/notifications' : '/me/notifications');
  const background = useQuery(user ? `notes-${user.id}` : null, () => api.listNotifications(), undefined, !ownsNotes);
  // On the notifications page a late read must refresh the list and the bell together.
  const notes = notificationList ?? background;
  const liveNotes=notificationList?.data, syncNotes=background.setData;
  useEffect(()=>{if(liveNotes)syncNotes(liveNotes)},[liveNotes,syncNotes]);
  usePolling(()=>{if(!ownsNotes&&!notificationList)background.reload()},60_000);
  const reloadNotes = notes.reload;
  useEffect(() => {
    window.addEventListener('tr:notes', reloadNotes);
    return () => window.removeEventListener('tr:notes', reloadNotes);
  }, [reloadNotes]);
  // In the messenger the live list already refreshes after reading an incoming
  // message. Reuse its counter rather than a second, stale request.
  const path = pathname.replace(/\/+$/, '');
  // Messenger owns its first list read before its lazy body registers the
  // live query. A competing background GET can consume a failed read and
  // hide Retry, just as on notifications. AI and first-contact routes do
  // not own the ordinary conversation list and keep the fallback counter.
  const ownsChats = role === 'student' ? /^\/me\/chats(?:\/(?!new$|assistant$)[^/]+)?$/.test(path)
    : role === 'tutor' && /^\/tutor\/chats(?:\/[^/]+)?$/.test(path);
  const backgroundChats = useQuery(user ? `chats-${user.id}` : null, () => api.listConversations(), undefined, !ownsChats);
  const chats = conversationList ?? backgroundChats;
  const liveChats=conversationList?.data,syncChats=backgroundChats.setData;
  useEffect(()=>{if(liveChats)syncChats(liveChats)},[liveChats,syncChats]);
  usePolling(()=>{if(!ownsChats&&!conversationList)backgroundChats.reload()},30_000);
  const prefix = role === 'tutor' ? '/tutor' : '/me';
  return {
    notifications: (notes.data??background.data)?.filter((n) => !n.read).length ?? 0,
    chats: (chats.data??backgroundChats.data)?.reduce((a, c) => a + c.unread, 0) ?? 0,
    prefix,
  };
}

/**
 * Разделы кабинета, у которых уже есть страницы. Остальных в меню нет, чтобы ни одна кнопка не вела на 404.
 * По мере сборки страниц сюда добавляются адреса (заявки, чаты, платежи, уведомления, админка).
 */
const READY = ['/me/favorites', '/learn', '/me/tutors', '/admin/metrics', '/me/history', '/tutor/history', '/tutor/materials', '/tutor/documents', '/teachers', '/me/lessons', '/me/account', '/me/requests', '/me/assistant', '/me/chats', '/tutor/requests', '/tutor/chats', '/tutor/lessons', '/tutor/schedule', '/tutor/finance', '/tutor/profile', '/tutor/students', '/tutor/account', '/me/notifications', '/tutor/notifications', '/tutor/reviews', '/admin'];
const ready = (to: string) => READY.some((p) => to === p || to.startsWith(`${p}/`));

// The tutor’s shared feed and response editor are one task in both navigation surfaces.
const tutorRequestSection = { to: '/tutor/requests', also: ['/requests'] } satisfies Pick<NavItem, 'to' | 'also'>;

const SAVED_TUTORS = { label: 'Избранное', to: '/me/favorites', icon: 'heart' };
const STUDENT_AI = { label: 'ИИ-помощник', to: '/me/assistant', also: ['/me/chats/assistant'], icon: 'assistant' };

const NAV: Record<Role, { top: NavItem[]; tabs: NavItem[] }> = {
  student: {
    top: [
      { label: 'Поиск', to: '/teachers', icon: 'search' },
      SAVED_TUTORS,
      { label: 'Заявки', to: '/me/requests', icon: 'list' },
      STUDENT_AI,
      { label: 'Тестирование', to: '/learn', icon: 'book' },
      { label: 'Сообщения', to: '/me/chats', icon: 'chat-bubble' },
      { label: 'Занятия', to: '/me/lessons', icon: 'cal', also: ['/book', '/me/disputes'] },
      { label: 'Профиль', to: '/me/account', icon: 'user', also: ['/me/history', '/me/tutors', '/me/notifications', '/account/subscription', '/checkout'] },
    ],
    tabs: [{ label: 'Поиск', to: '/teachers', icon: 'search' }, SAVED_TUTORS, STUDENT_AI, { label: 'Чаты', to: '/me/chats', icon: 'chat-bubble' }, { label: 'Профиль', to: '/me/account', icon: 'user', also: ['/learn', '/me/lessons', '/book', '/me/disputes', '/me/history', '/me/tutors', '/me/requests', '/me/notifications', '/account/subscription', '/checkout'] }],
  },
  tutor: {
    top: [
      { ...tutorRequestSection, label: 'Заявки', icon: 'list' },
      { label: 'Тестирование', to: '/learn', icon: 'book' },
      { label: 'Сообщения', to: '/tutor/chats', icon: 'chat-bubble' },
      { label: 'Занятия', to: '/tutor/lessons', icon: 'cal', also: ['/tutor/schedule', '/tutor/disputes'] },
      { label: 'Моя анкета', to: '/tutor/profile', icon: 'pen', also: ['/tutor/finance', '/tutor/reviews', '/tutor/documents'] },
      { label: 'Профиль', to: '/tutor/account', icon: 'user', also: ['/tutor/students', '/tutor/history', '/tutor/materials', '/tutor/pro-materials', '/tutor/notifications', '/account/subscription', '/checkout'] },
    ],
    tabs: [{ ...tutorRequestSection, label: 'Заявки', icon: 'circle-check' }, { label: 'Занятия', to: '/tutor/lessons', icon: 'cal', also: ['/tutor/schedule', '/tutor/disputes'] }, { label: 'Чаты', to: '/tutor/chats', icon: 'chat-bubble' }, { label: 'Профиль', to: '/tutor/account', icon: 'user', also: ['/learn', '/tutor/documents', '/tutor/profile', '/tutor/finance', '/tutor/students', '/tutor/history', '/tutor/materials', '/tutor/pro-materials', '/tutor/reviews', '/tutor/notifications', '/account/subscription', '/checkout'] }],
  },
  admin: {
    top: [{ label: 'Споры', to: '/admin/disputes', icon: 'flag', also: ['/admin/chat-reports'] }, { label: 'Отмены', to: '/admin/cancellations', icon: 'cal' }, { label: 'Отзывы', to: '/admin/reviews', icon: 'star' }, { label: 'Анкеты', to: '/admin/profiles', entry: '/admin/profiles?status=review', icon: 'school' }, { label: 'Документы', to: '/admin/documents', icon: 'doc' }, { label: 'Метрики', to: '/admin/metrics', icon: 'chart', also: ['/admin/subscriptions'] }],
    tabs: [{ label: 'Споры', to: '/admin/disputes', icon: 'flag', also: ['/admin/chat-reports'] }, { label: 'Отмены', to: '/admin/cancellations', icon: 'cal' }, { label: 'Отзывы', to: '/admin/reviews', icon: 'star' }, { label: 'Анкеты', to: '/admin/profiles', entry: '/admin/profiles?status=review', icon: 'school', also: ['/admin/documents'] }],
  },
};


/** Native Tab scrolling does not know that the public glass header covers
 * part of the viewport. Only compensate an actual geometric collision. */
function revealBelowHeader({ target, currentTarget }: FocusEvent<HTMLElement>, header: HTMLElement | null) {
  if (!header || !currentTarget.contains(target) || !target.matches(':focus-visible') || target.closest('dialog')) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return;
    const bar = header.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (bar.height && box.top < bar.bottom + 8 && box.bottom > 0 && box.right > bar.left && box.left < bar.right) {
      window.scrollBy({ top: box.top - bar.bottom - 8, behavior: 'instant' });
    }
  });
}

/** Browser focus scrolling treats the fixed tab bar as transparent. Reveal a
 * keyboard-focused control only when the bar would cover its visible area. */
function revealAboveTabBar({ currentTarget, target }: FocusEvent<HTMLElement>) {
  if (!currentTarget.contains(target) || !target.matches(':focus-visible') || target.closest('dialog')) return;
  const container = currentTarget.closest('.trk-app');
  const control = target.closest('.trk-check, .trk-switch-row') ?? target;
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return;
    const dock = container?.querySelector(':scope > .trk-tabbar')?.getBoundingClientRect();
    if (!dock?.height) return;
    const bounds = control.getBoundingClientRect();
    if (bounds.bottom <= dock.top - 4 || bounds.top >= dock.bottom || bounds.right <= dock.left || bounds.left >= dock.right) return;
    control.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  });
}

/**
 * Кабинет ученика, репетитора или администратора.
 * Компьютер: сворачиваемая стеклянная боковая панель. Телефон: нижняя панель вкладок.
 */
export function AppFrame({ role, children, narrow, chat, notificationList, conversationList }: PageLayoutOptions&{ role:Role;children:ReactNode }) {
  const { user, logout } = useSession();
  const exit = useMutation(() => logout());
  const counters = useCounters(role, notificationList, conversationList);
  const nav = NAV[role];
  const top = nav.top.filter((item) => ready(item.to));
  const accountItem = top.find((item) => item.to === `${counters.prefix}/account`);
  const tabs = nav.tabs.filter((t) => ready(t.to)).map((t) => t.icon === 'chat-bubble' ? { ...t, badge: counters.chats } : t.icon==='user' ? {...t,badge:counters.notifications} : t);
  const { pathname } = useLocation();
  // Exact visible destinations are menu entries; “also” and nested routes
  // only highlight a parent section and never lose their contextual return.
  const path = pathname.replace(/\/+$/, '') || '/';
  // These tasks need the entire interactive surface to end above the phone
  // dock, including after a validation error or a change of quiz question.
  const boundedTask = /^\/learn\/[^/]+\/[^/]+$/.test(path) || /^\/me\/lessons\/[^/]+\/(?:problem|review)$/.test(path) ||
    ['/admin/chat-reports', '/admin/reviews', '/me/requests/new'].includes(path);
  const desktopEntry = top.some(({ to }) => to === path);
  const phoneEntry = tabs.some(({ to }) => to === path) || (role === 'admin' && ['/admin/documents', '/admin/metrics'].includes(path));
  const menuEntry = phoneEntry ? 'all' : desktopEntry ? 'desktop' : 'none';
  const activeSection = top[currentSection(top, path)];
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('toprepet.sidebar-collapsed') === 'true'; }
    catch { return false; }
  });
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try { window.localStorage.setItem('toprepet.sidebar-collapsed', String(next)); }
    catch { /* The toggle still works when storage is disabled. */ }
  };
  const toggleLabel = sidebarCollapsed ? 'Развернуть меню' : 'Свернуть меню';
  const accountRole = { student: 'Ученик', tutor: 'Репетитор', admin: 'Администратор' }[role];
  const identity = user && <>
    <Avatar name={user.name} photo={user.photo} size={36} />
    <span className="trk-sidebar-account-text">
      <b>{user.name}</b>
      <small>{accountRole}</small>
    </span>
  </>;
  const sideNav = useRef<HTMLElement>(null);
  const sidePill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const list = sideNav.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !link || !list.clientHeight) return;
    const padding = 8;
    const top = link.offsetTop - padding;
    const bottom = link.offsetTop + link.offsetHeight + padding;
    if (top < list.scrollTop) list.scrollTop = Math.max(0, top);
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [path, activeSection]);
  const [sidePreview, setSidePreview] = useState<string | null>(null);
  const [sideRoute,setSideRoute]=useState(pathname);
  if(sideRoute!==pathname){setSideRoute(pathname);setSidePreview(null);}
  const sideIndicator = useSlidingIndicator(sideNav, sidePreview === null ? 'a[aria-current="page"]' : 'a[data-preview]', [pathname, sidePreview, sidebarCollapsed]);
  // Arm travel only after the first hovered row has painted at its own position.
  const previewing = sidePreview !== null;
  useLayoutEffect(() => {
    const nav = sideNav.current;
    if (!nav || !previewing) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => nav.setAttribute('data-gliding', ''));
    });
    return () => {
      cancelAnimationFrame(frame);
      nav.removeAttribute('data-gliding');
    };
  }, [previewing]);
  const sideDrag = useLensDrag({
    selector: 'a.trk-sidebar-link', active: '[aria-current="page"]', vertical: true,
    onStart: () => setSidePreview(null),
    onSelect: element => element.click(),
  });
  const adminMenu = useDropdownRef(role === 'admin');
  const adminActions = role === 'admin' ? (
    <div className="trk-admin-tools">
      <details className="trh-drop" ref={adminMenu}>
        <summary className="trk-iconbtn trk-round" aria-label="Администратор"><Icon name="more" /></summary>
        <div className="trh-drop-menu right">
          <Button size="s" variant="line" block className="trh-mb-only" to="/admin/documents">Документы</Button>
          <Button size="s" variant="line" block className="trh-mb-only" to="/admin/metrics">Метрики</Button>
          <Button size="s" variant="line" block loading={exit.pending} onClick={() => { void exit.run(); }}>Выйти</Button>
        </div>
      </details>
    </div>
  ) : null;

  return (
    <div className={cx('wash trh-page trh-tight trk-app', `tabs-${tabs.length}`, sidebarCollapsed && 'trk-sidebar-collapsed', boundedTask && 'trk-task-viewport', chat && `trk-chat-${chat}`)} style={{ '--n': tabs.length } as CSSProperties}>
      <DesktopLens id="sidebar-optics" elementRef={sidePill} />
      <aside className="trk-sidebar" aria-label="Кабинет">
        <div className="trk-sidebar-top">
          {!sidebarCollapsed && <Logo />}
          <button type="button" className="trk-sidebar-toggle" onClick={toggleSidebar} aria-label={toggleLabel} aria-expanded={!sidebarCollapsed} aria-controls="trk-sidebar-navigation" title={toggleLabel}>
            <Icon name="sidebar" />
          </button>
        </div>
        <nav id="trk-sidebar-navigation" ref={sideNav} style={sideDrag.style ?? sideIndicator} data-dragging={sideDrag.dragging ? '' : undefined} {...sideDrag.handlers} className="trk-sidebar-nav has-pill" aria-label="Разделы кабинета" onPointerLeave={() => { setSidePreview(null); sideDrag.handlers.onPointerLeave(); }}>
          <span ref={sidePill} hidden={!sideIndicator && !sideDrag.style} className="trk-side-pill" aria-hidden="true" />
          {top.filter((item) => item !== accountItem).map((item) => {
            const active = item === activeSection;
            const unread = item.icon === 'chat-bubble' ? counters.chats : item.icon === 'bell' ? counters.notifications : 0;
            const label = unread ? `${item.label}, непрочитанных: ${unread}` : item.label;
            return (
              <Link key={item.to} to={item.entry ?? item.to} draggable={false} aria-label={label} title={item.label} aria-current={active ? 'page' : undefined}
                data-preview={sidePreview === item.to ? "" : undefined} onPointerEnter={(event) => { if (event.pointerType !== 'touch' && !sideDrag.dragging) setSidePreview(item.to); }}
                onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setSidePreview(item.to); }}
                onBlur={(event) => { if (!event.currentTarget.closest('nav')?.matches(':hover')) setSidePreview(null); }}
                className={cx('trk-sidebar-link', active && 'cur')}>
                <Icon name={item.icon} /><span className="trk-sidebar-label">{item.label}</span><UnreadBadge count={unread} className="trk-sidebar-count" />
              </Link>
            );
          })}
        </nav>
        <div className="trk-sidebar-footer">
          {user && (accountItem
            ? <Link className="trk-sidebar-account" to={accountItem.to} aria-label={`Профиль, ${user.name}`} aria-description={counters.notifications ? `Непрочитанных уведомлений: ${counters.notifications}` : undefined} title={user.name} aria-current={activeSection === accountItem ? 'page' : undefined}>{identity}<UnreadBadge count={counters.notifications} className="trk-sidebar-count" /></Link>
            : <div className="trk-sidebar-account" title={user.name}>{identity}</div>)}
        </div>
      </aside>
      <div className="trk-app-content">
        <header className="hdr surf trh-hdr trk-app-hdr">
          {role !== 'admin' && (
            <span className="icons">
              {ready(`${counters.prefix}/notifications`) && <IconButton icon="bell" label="Уведомления" to={`${counters.prefix}/notifications`} badge={counters.notifications} className="trk-hdr-ic" />}
              {ready(`${counters.prefix}/chats`) && <IconButton icon="chat" label="Сообщения" to={`${counters.prefix}/chats`} badge={counters.chats || false} className="trk-hdr-ic" />}
            </span>
          )}
        </header>
        <main id="main" tabIndex={-1} className={cx('trh-main', narrow && 'trk-narrow')} onFocusCapture={revealAboveTabBar}>
          <FormError error={exit.error} />
          <ShellMenuEntry.Provider value={menuEntry}>
            <ShellHeaderActions.Provider value={adminActions}><ShellUnreadNotifications.Provider value={counters.notifications}>{children}</ShellUnreadNotifications.Provider></ShellHeaderActions.Provider>
          </ShellMenuEntry.Provider>
        </main>
      </div>
      <TabBar tabs={tabs} />
    </div>
  );
}

/** Keep the existing layout entry point for standalone tests and route bodies.
 * Normal authenticated routes put only their changing content in the frame. */
export function AppLayout(props:PageLayoutOptions&{role:Role;children:ReactNode}) {
  const shell=useRouteShell();
  return shell?.kind==='cabinet'&&shell.role===props.role
    ? <ShellPage {...props}/>
    : <AppFrame {...props}/>;
}
