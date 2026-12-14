import { DesktopLens, movingLens } from '../ui/desktop-lens';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useMutation, useQuery, type Query } from '../api/hooks';
import { homeFor, useSession } from '../api/session';
import type { Notification, Role } from '../api/types';
import { Avatar, Button, FormError, Icon, IconButton, SearchField, rubberPillFrames, useDropdownRef, useSlidingIndicator } from '../ui';
import PublicHeaderGlass from './public-header-glass';
import './private.css';

const cx = (...p: (string | false | undefined)[]) => p.filter(Boolean).join(' ');

const DRAG_PX = 6; // на сколько сдвинуть палец, чтобы нажатие стало перетаскиванием
const MOVE_MS = 440;

// Keep the indicator position across route layouts that remount the tab bar.
let lastPill: { left: number; cellWidth: number; tabs: string } | null = null;
const lastSidebar = new Map<Role, { pathname: string; top: string; width: number }>();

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
  const gesture = useRef<{ id: number; x: number; offset: number; moved: boolean; bounds: DOMRect; cells: ReturnType<typeof cellsOf> } | null>(null);
  const motion = useRef<{ animation: Animation; dest: number; width: number } | null>(null);
  const swallowClick = useRef(false);
  const placed = useRef(false);
  const [width, setWidth] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null); // пункт под пальцем: подсвечивает значок
  const tabSet = tabs.map((tab) => tab.to).join('|');
  const target = currentSection(tabs, pathname);
  const shown = dragIndex ?? target;

  // палец в долях пункта: 0 — первый пункт, n−1 — последний
  const posAt = (clientX: number, { bounds, cells }: NonNullable<typeof gesture.current>) => {
    if (cells.length < 2) return 0;
    const host = bar.current;
    const liveBounds = host?.getBoundingClientRect() ?? bounds;
    const scale = host ? liveBounds.width / host.offsetWidth : 1;
    const x = (clientX - liveBounds.left) / scale;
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
    const live = bounds ? (bounds.left - host.getBoundingClientRect().left) / (host.getBoundingClientRect().width / host.offsetWidth) : previous?.left ?? dest;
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
    const anim = el.animate(
      rubberPillFrames(dest - live, dist).map((frame) => ({
        ...frame,
        ...at(live + (dest - live) * (frame.offset ?? 0)),
      })),
      { duration, easing: 'cubic-bezier(.22,.65,.25,1)', fill: 'both' },
    );
    anim.pause();
    anim.currentTime = 0;
    motion.current = { animation: anim, dest, width: w };
    lastPill = { left: live, cellWidth: w, tabs: tabSet };
    let elapsed = 0;
    let previousFrame: number | undefined;
    // Cap each step so a slow route render cannot skip most of the glide in one frame.
    const frame = (now: number) => {
      if (!el.isConnected || motion.current?.animation !== anim) return;
      elapsed = Math.min(duration, elapsed + Math.min(now - (previousFrame ?? now), 36));
      previousFrame = now;
      if (elapsed >= duration) {
        anim.cancel();
        motion.current = null;
        lastPill = { left: dest, cellWidth: w, tabs: tabSet };
        return;
      }
      anim.currentTime = elapsed;
      const progress = anim.effect?.getComputedTiming().progress ?? 0;
      lastPill = { left: live + (dest - live) * progress, cellWidth: w, tabs: tabSet };
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, [tabSet]);

  useLayoutEffect(() => () => {
    motion.current?.animation.cancel();
    motion.current = null;
  }, [tabSet]);
  // пилюля идёт за пальцем без анимации и без перерисовки страницы
  const follow = (pos: number, cells: ReturnType<typeof cellsOf>) => {
    const el = pill.current;
    if (!el || !cells.length) return;
    motion.current?.animation.cancel();
    motion.current = null;
    const left = leftOf(cells, pos);
    el.style.width = `${cells[0].width}px`;
    el.style.transform = `translateX(${left}px)`;
    placed.current = true;
    lastPill = { left, cellWidth: cells[0].width, tabs: tabSet };
  };

  const finish = () => { gesture.current = null; setDragIndex(null); };

  const onPointerDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const host = bar.current;
    if (!host) return;
    const cells = cellsOf(host);
    if (!cells.length) return;
    const active = { id: e.pointerId, x: e.clientX, offset: 0, moved: false, bounds: host.getBoundingClientRect(), cells };
    gesture.current = active;
    try { host.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
    const index = Math.round(posAt(e.clientX, active));
    active.offset = e.clientX - active.bounds.left - (cells[index].left + cells[index].width / 2) * (active.bounds.width / host.offsetWidth);
    setDragIndex(index);
  };
  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (g?.id !== e.pointerId) return;
    if (!g.moved && Math.abs(e.clientX - g.x) > DRAG_PX) g.moved = true;
    if (!g.moved) return;
    const pos = posAt(e.clientX - g.offset, g);
    follow(pos, g.cells);
    const index = Math.round(pos);
    setDragIndex((prev) => (prev === index ? prev : index));
  };
  const onPointerUp = (e: PointerEvent) => {
    const g = gesture.current;
    if (g?.id !== e.pointerId) return;
    if (e.clientX < g.bounds.left || e.clientX > g.bounds.right || e.clientY < g.bounds.top - 20 || e.clientY > g.bounds.bottom + 20) { onCancel(e); return; }
    const index = Math.round(posAt(e.clientX - (g.moved ? g.offset : 0), g));
    const to = tabs[index];
    finish();
    // и нажатие, и перетаскивание открывают раздел здесь; обычный клик по ссылке после этого не нужен
    swallowClick.current = true;
    window.setTimeout(() => { swallowClick.current = false; }, 0);
    const cells = bar.current ? cellsOf(bar.current) : [];
    if (cells[index]) glide(cells[index].left, cells[index].width);
    if (to && pathname !== to.to) void navigate(to.to);
  };

  const onCancel = (e: PointerEvent) => {
    if (gesture.current?.id !== e.pointerId) return;
    finish();
    const cells = bar.current ? cellsOf(bar.current) : [];
    if (cells[target]) glide(cells[target].left, cells[target].width);
  };
  // обработчики вешаем на элемент в эффекте: nav сам по себе не интерактивен
  useEffect(() => {
    const el = bar.current;
    if (!el) return undefined;
    const onContext = (e: Event) => e.preventDefault();
    const onClick = (e: Event) => { if (swallowClick.current) e.preventDefault(); };
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onCancel);
    el.addEventListener('contextmenu', onContext);
    el.addEventListener('click', onClick, true);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onCancel);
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
    <nav ref={bar} className={cx('tabbar trk-tabbar', tabs.length === 5 && 'five', dragIndex !== null && 'press')} aria-label="Разделы" style={{ '--n': tabs.length } as CSSProperties}>
      <span ref={pill} className="tabpill" hidden={shown < 0} aria-hidden="true" />
      {tabs.map((t, i) => (
        <Link key={t.to} to={t.to} draggable={false} aria-current={i === target ? 'page' : undefined} className={cx('tab', i === shown && 'cur')}>
          {t.icon === 'user' && user ? <Avatar name={user.name} photo={user.photo} size={28} /> : <Icon name={t.icon} />}
          <span className="trk-sr">{t.label}</span>
          {!!t.badge && <span className="trk-sr">, непрочитанных: {t.badge}</span>}
        </Link>
      ))}
    </nav>
  );
}

function Logo() {
  return <Link className="logo" to="/" aria-label="TopRepet, главная"><i className="logo-mark" aria-hidden="true" />toprepet</Link>;
}

function Footer() {
  return (
    <footer className="foot">
      <div className="g8 u-align-start">
        <span className="logo logo-l"><i className="logo-mark" aria-hidden="true" />toprepet</span>
        <p className="cap trh-foot-cap">Сервис частных репетиторов</p>
        <p className="muted sm">© 2026 TopRepet</p>
      </div>
      <nav aria-label="Ссылки в подвале">
        <Link to="/for-repetitor/">Для репетиторов</Link>
        <Link to="/help">Помощь</Link>
        <Link to="/blog">Блог</Link>
        <Link to="/legal/">Документы</Link>
      </nav>
    </footer>
  );
}

const PUBLIC_NAV: [string, string][] = [['Репетиторы', '/teachers'], ['Для репетиторов', '/for-repetitor'], ['Блог', '/blog']];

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
    return <Button to={homeFor(user.role)} size={block ? 'lg' : 's'} block={block} icon="user" onClick={onClick}>{user.role === 'admin' ? 'Админка' : 'Кабинет'}</Button>;
  }
  return <Button size={block ? 'lg' : 's'} block={block} to="/login" onClick={onClick}>Войти</Button>;
}

/** Публичные страницы: стеклянная шапка с мобильной панелью меню, контент и подвал. */
export function PublicLayout({ children, tight, bareMobile, narrow, hideSignIn }: { children: ReactNode; tight?: boolean; bareMobile?: boolean; narrow?: boolean; hideSignIn?: boolean }) {
  const { pathname } = useLocation();
  const { user, checking, error } = useSession();
  // меню закрывается само при переходе: открытым оно считается только на той странице, где его открыли
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menu = menuAt === pathname;
  const setMenu = (open: boolean) => setMenuAt(open ? pathname : null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuDialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const catalog = /^\/teachers\/?$/.test(pathname);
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
  const [showJump, setShowJump] = useState(false);
  useLayoutEffect(() => {
    const bar = header.current;
    if (!catalog || !bar) return;
    // Keep the header slot stable; a focused shortcut must survive manual scrolling.
    const update = () => {
      const field = document.querySelector('main .trh-catalog-search');
      setShowJump(!!field && field.getBoundingClientRect().top < bar.getBoundingClientRect().bottom);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const observer = new ResizeObserver(update);
    observer.observe(document.body);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [catalog, user?.role]);
  const headerSlot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element || !headerSlot.current) return;
    const update = () => { if (headerSlot.current) headerSlot.current.style.height = `${element.getBoundingClientRect().height}px`; };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pathname, user?.role]);
  useLayoutEffect(() => {
    if (!menu || !menuDialog.current) return;
    const dialog = menuDialog.current;
    const mobile = window.matchMedia('(max-width: 760px)');
    // Resizing to desktop must also remove the modal state and restore the page.
    const closeOnDesktop = () => { if (!mobile.matches) setMenuAt(null); };
    if (!mobile.matches) { closeOnDesktop(); return; }
    dialog.showModal();
    closeButton.current?.focus({ preventScroll: true });
    const dismissBackdrop = (event: MouseEvent) => { if (event.target === dialog) closeMenu(); };
    const wrapFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      // Native modal blocks the page; wrap Tab too so it doesn't go to browser chrome.
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)'));
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    dialog.addEventListener('click', dismissBackdrop);
    dialog.addEventListener('keydown', wrapFocus);
    mobile.addEventListener('change', closeOnDesktop);
    return () => {
      mobile.removeEventListener('change', closeOnDesktop);
      dialog.removeEventListener('click', dismissBackdrop);
      dialog.removeEventListener('keydown', wrapFocus);
      dialog.close();
    };
  }, [menu, closeMenu]);
  // вошедшие ученик и репетитор остаются в своей оболочке: «Найти репетитора» не выбрасывает на экран до входа
  if (user && user.role !== 'admin' && /^\/(teachers|help|requests)(\/|$)/.test(pathname)) return <AppLayout role={user.role}>{children}</AppLayout>;
  return (
    <>
      <div className={cx('wash trh-page', tight && 'trh-tight', bareMobile && 'trh-bare')}>
        <div ref={headerSlot} className="trh-public-nav-slot">
          <DesktopLens id="nav-optics" target=".trh-public-nav > .hdr" />
          <div className="trh-public-nav">
            <header ref={header} className={cx('hdr surf trh-hdr', glassHome && 'trh-glass-home')}>
              {glassHome && <PublicHeaderGlass />}
              <Logo />
              {catalog
                ? <Button variant="line" size="s" icon="search" className={cx('trh-catalog-jump', !showJump && 'trh-jump-idle')} onClick={focusCatalogSearch}>К поиску</Button>
                : pathname !== '/' && <HeaderSearch />}
              <nav {...movingLens} className={cx('sky-links', pathname !== '/' && 'pearl-nav', catalog && showJump && 'pearl-jump')} aria-label="Разделы сайта">
                  <Link to="/teachers">Репетиторы</Link>
                  <Link to="/learn">Разборы</Link>
                  {(!user || user.role === 'student') && <Link className="pearl-extra" to="/me/requests/new">Создать заявку</Link>}
                  <Link to="/for-repetitor/">Преподавателям</Link>
                </nav>
              {!hideSignIn && <span className="fr trh-actions"><SessionActions /></span>}
              <button ref={menuButton} type="button" className="btn btn-icon trh-burger" aria-label="Открыть меню" aria-haspopup="dialog" aria-expanded={menu} aria-controls={menu ? 'public-menu' : undefined} onClick={() => setMenu(true)}><Icon name="menu" /></button>
            </header>
            {menu && (
              <dialog id="public-menu" ref={menuDialog} className="trh-menu-frame" aria-label="Меню сайта"
                onCancel={(event) => { event.preventDefault(); closeMenu(); }}>
                <button ref={closeButton} type="button" className="btn btn-icon trh-menu-close" aria-label="Закрыть меню" onClick={() => closeMenu()}><Icon name="x" /></button>
                <div className="trh-menu">
                  <nav className="trh-menu-list" aria-label="Меню">
                    {[...PUBLIC_NAV, ...(user?.role === 'tutor' ? [] : [['Ai-репет', '/assistant']]), ...(user ? [['Заявки учеников', '/requests']] : []), ['Помощь', '/help'], ...(user ? [] : [['Регистрация', '/signup']])].map(([label, to]) => <Link key={to} to={to} onClick={() => closeMenu(false)}>{label}<Icon name="right" /></Link>)}
                  </nav>
                  {catalog && <Button variant="line" block icon="search" onClick={focusCatalogSearch}>К поиску</Button>}
                  <div className="g10 u-mt-auto"><SessionActions block onClick={() => closeMenu(false)} /></div>
                </div>
              </dialog>
            )}
          </div>
        </div>
        <main id="main" tabIndex={-1} className={cx('trh-main', narrow && 'trk-narrow')}>{children}</main>
        <Footer />
      </div>
    </>
  );
}

/** Вход, регистрация, восстановление: публичная шапка и узкая колонка по центру. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return <PublicLayout tight narrow>{children}</PublicLayout>;
}

interface NavItem { label: string; to: string; icon: string; badge?: number; /** Другие адреса, которые подсвечивают этот пункт. */ also?: string[] }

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

function useCounters(role: Role, notificationList?: Query<Notification[]>) {
  const { user } = useSession();
  // On the notifications page a late read must refresh the list and the bell together.
  const background = useQuery(user && !notificationList ? `notes-${user.id}` : null, () => api.listNotifications());
  const notes = notificationList ?? background;
  const reloadNotes = notes.reload;
  useEffect(() => {
    window.addEventListener('tr:notes', reloadNotes);
    return () => window.removeEventListener('tr:notes', reloadNotes);
  }, [reloadNotes]);
  const chats = useQuery(user ? `chats-${user.id}` : null, () => api.listConversations());
  const prefix = role === 'tutor' ? '/tutor' : '/me';
  return {
    notifications: notes.data?.filter((n) => !n.read).length ?? 0,
    chats: chats.data?.reduce((a, c) => a + c.unread, 0) ?? 0,
    prefix,
  };
}

/**
 * Разделы кабинета, у которых уже есть страницы. Остальных в меню нет, чтобы ни одна кнопка не вела на 404.
 * По мере сборки страниц сюда добавляются адреса (заявки, чаты, платежи, уведомления, админка).
 */
const READY = ['/me/tutors', '/admin/metrics', '/me/history', '/tutor/history', '/tutor/materials', '/tutor/documents', '/teachers', '/me/lessons', '/me/account', '/me/requests', '/me/chats', '/tutor/requests', '/tutor/chats', '/tutor/lessons', '/tutor/schedule', '/tutor/finance', '/tutor/profile', '/tutor/students', '/tutor/account', '/me/notifications', '/tutor/notifications', '/tutor/reviews', '/admin'];
const ready = (to: string) => READY.some((p) => to === p || to.startsWith(`${p}/`));

const NAV: Record<Role, { top: NavItem[]; tabs: NavItem[] }> = {
  student: {
    top: [{ label: 'Найти репетитора', to: '/teachers', icon: 'search' }, { label: 'Ai-репет', to: '/me/chats/assistant', icon: 'chat-round' }, { label: 'Мои уроки', to: '/me/lessons', icon: 'cal', also: ['/book', '/me/disputes'] }, { label: 'История обучения', to: '/me/history', icon: 'chart' }, { label: 'Мои заявки', to: '/me/requests', icon: 'list' }, { label: 'Мои репетиторы', to: '/me/tutors', icon: 'school' }, { label: 'Сообщения', to: '/me/chats', icon: 'chat-bubble' }, { label: 'Уведомления', to: '/me/notifications', icon: 'bell' }, { label: 'Профиль', to: '/me/account', icon: 'user' }],
    tabs: [{ label: 'Поиск', to: '/teachers', icon: 'search' }, { label: 'Занятия', to: '/me/lessons', icon: 'book', also: ['/book', '/me/disputes'] }, { label: 'Чаты', to: '/me/chats', icon: 'chat-bubble' }, { label: 'Профиль', to: '/me/account', icon: 'user', also: ['/me/history', '/me/tutors', '/me/requests', '/me/notifications'] }],
  },
  tutor: {
    top: [{ label: 'Уроки', to: '/tutor/lessons', icon: 'cal', also: ['/tutor/disputes'] }, { label: 'Расписание', to: '/tutor/schedule', icon: 'clock' }, { label: 'Заявки и отклики', to: '/tutor/requests', icon: 'list' }, { label: 'Сообщения', to: '/tutor/chats', icon: 'chat-bubble' }, { label: 'Ученики', to: '/tutor/students', icon: 'person-plus', also: ['/tutor/history', '/tutor/materials'] }, { label: 'Размещение', to: '/tutor/finance', icon: 'wallet' }, { label: 'Отзывы', to: '/tutor/reviews', icon: 'star' }, { label: 'Анкета', to: '/tutor/profile', icon: 'pen' }, { label: 'Документы', to: '/tutor/documents', icon: 'doc' },{ label: 'Уведомления', to: '/tutor/notifications', icon: 'bell' }, { label: 'Профиль', to: '/tutor/account', icon: 'user' }],
    tabs: [{ label: 'Заявки', to: '/tutor/requests', icon: 'circle-check' }, { label: 'Занятия', to: '/tutor/lessons', icon: 'book', also: ['/tutor/schedule', '/tutor/disputes'] }, { label: 'Чаты', to: '/tutor/chats', icon: 'chat-bubble' }, { label: 'Профиль', to: '/tutor/account', icon: 'user', also: ['/tutor/documents', '/tutor/profile', '/tutor/finance', '/tutor/students', '/tutor/history', '/tutor/materials', '/tutor/reviews', '/tutor/notifications'] }],
  },
  admin: {
    top: [{ label: 'Споры', to: '/admin/disputes', icon: 'flag', also: ['/admin/chat-reports'] }, { label: 'Отмены', to: '/admin/cancellations', icon: 'cal' }, { label: 'Отзывы', to: '/admin/reviews', icon: 'star' }, { label: 'Анкеты', to: '/admin/profiles', icon: 'school' }, { label: 'Документы', to: '/admin/documents', icon: 'doc' }, { label: 'Метрики', to: '/admin/metrics', icon: 'chart' }],
    tabs: [{ label: 'Споры', to: '/admin/disputes', icon: 'flag', also: ['/admin/chat-reports'] }, { label: 'Отмены', to: '/admin/cancellations', icon: 'cal' }, { label: 'Отзывы', to: '/admin/reviews', icon: 'star' }, { label: 'Анкеты', to: '/admin/profiles', icon: 'school' }, { label: 'Документы', to: '/admin/documents', icon: 'doc' }],
  },
};

function useSidebarDrag(items: NavItem[]) {
  const navigate = useNavigate();
  const gesture = useRef<{ pointer: number; y: number; top: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const end = (event: ReactPointerEvent<HTMLElement>, commit = false) => {
    const drag = gesture.current;
    if (drag?.pointer !== event.pointerId) return;
    gesture.current = null;
    const nav = event.currentTarget;
    nav.style.removeProperty('--side-drag-y');
    nav.removeAttribute('data-dragging');
    if (!drag.moved) return;
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    if (!commit) return;

    const bounds = nav.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    const rows = [...nav.querySelectorAll<HTMLAnchorElement>('.trk-sidebar-link')];
    const y = drag.top + event.clientY - drag.y;
    const target = rows.reduce<HTMLAnchorElement | null>((nearest, row) =>
      !nearest || Math.abs(row.offsetTop - y) < Math.abs(nearest.offsetTop - y) ? row : nearest, null);
    if (target && !target.classList.contains('cur')) {
      const item = items[rows.indexOf(target)];
      if (item) void navigate(item.to);
    }
  };

  return {
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.pointerType !== 'mouse' || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const row = (event.target as Element).closest<HTMLAnchorElement>('.trk-sidebar-link');
      if (row) gesture.current = { pointer: event.pointerId, y: event.clientY, top: row.offsetTop, moved: false };
    },
    onPointerMove(event: ReactPointerEvent<HTMLElement>) {
      const drag = gesture.current;
      if (drag?.pointer !== event.pointerId || event.buttons !== 1) return;
      const difference = event.clientY - drag.y;
      if (!drag.moved && Math.abs(difference) < DRAG_PX) return;
      const nav = event.currentTarget;
      const rows = nav.querySelectorAll<HTMLElement>('.trk-sidebar-link');
      const first = rows[0];
      const last = rows[rows.length - 1];
      if (!first || !last) return;
      if (!drag.moved) {
        drag.moved = true;
        try { nav.setPointerCapture(event.pointerId); } catch { /* указатель уже отпущен */ }
        nav.setAttribute('data-dragging', '');
        nav.querySelector('.trk-side-pill')?.getAnimations().forEach((animation) => animation.cancel());
      }
      nav.style.setProperty('--side-drag-y', `${Math.min(last.offsetTop, Math.max(first.offsetTop, drag.top + difference))}px`);
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => end(event, true),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => end(event),
    onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => end(event),
    onPointerLeave(event: ReactPointerEvent<HTMLElement>) {
      if (!gesture.current?.moved) end(event);
    },
    onClickCapture(event: React.MouseEvent<HTMLElement>) {
      if (suppressClick.current) event.preventDefault();
    },
  };
}

/**
 * Кабинет ученика, репетитора или администратора.
 * Компьютер: стеклянная шапка с разделами и значками. Телефон: без закреплённой шапки, снизу стеклянная панель вкладок.
 */
export function AppLayout({ role, children, narrow, chat, notificationList }: { role: Role; children: ReactNode; narrow?: boolean; chat?: 'list' | 'thread'; notificationList?: Query<Notification[]> }) {
  const { user, logout } = useSession();
  const exit = useMutation(() => logout());
  const counters = useCounters(role, notificationList);
  const nav = NAV[role];
  const top = nav.top.filter((item) => ready(item.to));
  const tabs = nav.tabs.filter((t) => ready(t.to)).map((t) => (t.icon === 'chat-bubble' ? { ...t, badge: counters.chats } : t));
  const accountTo = role === 'admin' ? '/admin/disputes' : `${counters.prefix}/account`;
  const { pathname } = useLocation();
  const activeSection = currentSection(top, pathname);
  const adminMenu = useDropdownRef(role === 'admin');
  const sideNav = useRef<HTMLElement>(null);
  const sideDrag = useSidebarDrag(top);
  const sidePill = useSlidingIndicator(sideNav, '.trk-sidebar-link.cur', [pathname, top.length]);
  const sideTop = (sidePill as Record<string, string> | undefined)?.['--iy'];
  useLayoutEffect(() => {
    const nav = sideNav.current;
    const indicator = nav?.querySelector('.trk-side-pill');
    if (!nav || !indicator || !sideTop || !nav.offsetWidth) return;
    const previous = lastSidebar.get(role);
    lastSidebar.set(role, { pathname, top: sideTop, width: nav.offsetWidth });
    if (!previous || previous.pathname === pathname || previous.top === sideTop || previous.width !== nav.offsetWidth || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = indicator.animate([
      { transform: `translateY(${previous.top})` },
      { transform: `translateY(${sideTop})` },
    ], { duration: 340, easing: 'cubic-bezier(.22,.65,.25,1)' });
    return () => animation.cancel();
  }, [role, pathname, sideTop]);
  return (
    <div className={cx('wash trh-page trh-tight trk-app', `tabs-${tabs.length}`, chat && `trk-chat-${chat}`)} style={{ '--n': tabs.length } as CSSProperties}>
      <aside className="trk-sidebar" aria-label="Кабинет">
        <Logo />
        <nav ref={sideNav} className={cx('trk-sidebar-nav', sidePill && 'has-pill')} aria-label="Разделы кабинета" style={sidePill} {...sideDrag}>
          <span className="trk-side-pill" aria-hidden="true" />
          {top.map((item, index) => {
            const active = index === activeSection;
            const unread = item.icon === 'chat-bubble' ? counters.chats : item.icon === 'bell' ? counters.notifications : 0;
            return (
              <Link key={item.to} to={item.to} draggable={false} aria-current={active ? 'page' : undefined}
                className={cx('trk-sidebar-link', active && 'cur')}>
                <Icon name={item.icon} /><span>{item.label}</span>
                {unread > 0 && <span className="trk-sr">, непрочитанных: {unread}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="trk-app-content">
        <header className="hdr surf trh-hdr trk-app-hdr">
          {role !== 'admin' && (
            <span className="icons">
              {ready(`${counters.prefix}/notifications`) && <IconButton icon="bell" label="Уведомления" to={`${counters.prefix}/notifications`} badge={counters.notifications} className="trk-hdr-ic" />}
              {ready(`${counters.prefix}/chats`) && <IconButton icon="chat" label="Сообщения" to={`${counters.prefix}/chats`} badge={counters.chats || false} className="trk-hdr-ic" />}
              <Link className="trk-ava-link" to={accountTo} aria-label="Профиль"><Avatar name={user?.name ?? '•'} size={44} /></Link>
            </span>
          )}
        </header>
        <main id="main" tabIndex={-1} className={cx('trh-main', narrow && 'trk-narrow')}>
          {role === 'admin' && (
            <div className="trk-admin-tools">
              <details className="trh-drop" ref={adminMenu}>
                <summary className="chipf"><Icon name="settings" />Администратор<Icon name="down" /></summary>
                <div className="trh-drop-menu right">
                  <Button size="s" variant="line" block icon="chart" className="trh-mb-only" to="/admin/metrics">Метрики</Button>
                  <Button size="s" variant="line" block loading={exit.pending} onClick={() => { void exit.run(); }}>Выйти</Button>
                </div>
              </details>
            </div>
          )}
          <FormError error={exit.error} />
          {children}
        </main>
      </div>
      <TabBar tabs={tabs} />
    </div>
  );
}
