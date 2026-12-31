import { useLiquidLens } from './liquid-lens';
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Query } from '../api/hooks';
import { initial } from '../lib/format';
import { publicAvatarCors } from '../lib/avatar-cors';
import { Icon } from './icon';
import './unread-badge.css';
import { DesktopLens } from './desktop-lens';
import { lensViewportRect, useLensDrag } from './lens-drag';
import { reducedMotion, rubberPillFrames, useSlidingIndicator } from './motion';

export { Icon };

/** A visual 99+ never replaces the exact accessible count. */
export function UnreadBadge({ count, className = '', announce = false }: { count: number; className?: string; announce?: boolean }) {
  if (!Number.isFinite(count) || count <= 0) return null;
  return <span className={`trk-unread-count ${className}`.trim()} aria-hidden={announce ? undefined : true}>
    {announce && <span className="trk-sr">Непрочитанных: {count}</span>}
    <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
  </span>;
}

/** Единая строка перехода или действия в настройках и личном кабинете. */
export function NavigationGroup({ children }: { children: ReactNode }) {
  const rows = useLiquidLens<HTMLDivElement>('.trk-navrow', { refraction: 'adaptive' });
  return (
    <div {...rows.hostProps} className="trk-profile-sections lg-glide-host">
      {children}
      {rows.lens}
    </div>
  );
}

export function NavigationRow({ icon, children, description, to, onClick, unread }: { icon: string; children: ReactNode; description?: string; to?: string; onClick?: () => void; unread?: number }) {
  const location = useLocation();
  const id = useId();
  const className = cx('trk-navrow', !!description && 'trk-navrow-described', !!unread && 'trk-navrow-with-count');
  const accessible = { ...(description ? { 'aria-labelledby': id, 'aria-describedby': id + '-detail' } : {}), 'aria-description': unread ? 'Непрочитанных уведомлений: ' + unread : undefined };
  const content = <><Icon name={icon} /><span>{description ? <><span id={id}>{children}</span><small id={id + '-detail'}>{description}</small></> : children}</span><UnreadBadge count={unread ?? 0} /><Icon name="right" /></>;
  return to
    ? <Link className={className} {...accessible} to={to} state={{ from: location.pathname + location.search }}>{content}</Link>
    : <button type="button" className={className} {...accessible} onClick={onClick}>{content}</button>;
}

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/* ---------- Кнопки ---------- */

export type ButtonVariant = 'primary' | 'line' | 'warm' | 'fill' | 'soft' | 'ink' | 'danger';

export interface ButtonProps {
  state?: unknown;
  children?: ReactNode;
  variant?: ButtonVariant;
  buttonRef?: Ref<HTMLButtonElement>;
  'aria-pressed'?: boolean;
  size?: 's' | 'md' | 'lg';
  block?: boolean;
  /** Внутренняя ссылка. */
  to?: string;
  /** Внешняя ссылка, открывается в новой вкладке. */
  href?: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  loading?: boolean;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
  'aria-disabled'?: boolean;
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
}

/** Единственная кнопка интерфейса: текст без пиктограммы; для отдельного значка используйте IconButton. */
export function Button({ children, variant = 'primary', size = 'md', block, to, href, onClick, type = 'button', disabled, loading, className, style, state, buttonRef, ...rest }: ButtonProps) {
  const cls = cx('btn', `btn-${variant}`, size === 'lg' && 'btn-lg', size === 's' && 'btn-s', block && 'btn-block', loading && 'trk-loading', className);
  const inactive = disabled || loading;
  if (to && !inactive) return <Link className={cls} to={to} state={state} style={style} aria-label={rest['aria-label']} onClick={onClick}>{children}</Link>;
  if (href && !inactive) return <a className={cls} href={href} target="_blank" rel="noopener noreferrer" style={style} aria-label={rest['aria-label']} onClick={onClick}>{children}</a>;
  return (
    <button ref={buttonRef} type={type} className={cls} onClick={onClick} disabled={inactive} aria-busy={loading || undefined} style={style} aria-label={rest['aria-label']} aria-disabled={rest['aria-disabled'] || undefined} aria-expanded={rest['aria-expanded']} aria-controls={rest['aria-controls']} aria-pressed={rest['aria-pressed']}>
      {children}
    </button>
  );
}

/** Круглая кнопка со значком (уведомления, назад, закрыть). */
export function IconButton({ icon, label, to, onClick, surf, badge, className, type = 'button', disabled, state }: { icon: string; label: string; to?: string; onClick?: () => void; surf?: boolean; badge?: number | boolean; className?: string; type?: 'button' | 'submit'; disabled?: boolean; state?: unknown }) {
  const cls = cx('trk-iconbtn', surf && 'surf', !className?.includes('trk-addbtn') && 'trk-round', className);
  const count = typeof badge === 'number' ? badge : undefined;
  const marker = count !== undefined ? <UnreadBadge className="trk-badge" count={count} />
    : badge ? <span className="trk-badge" aria-hidden="true" /> : null;
  const countDescription = count && count > 0 ? 'Непрочитанных: ' + count : undefined;
  if (to && !disabled) return <Link className={cls} to={to} state={state} aria-label={label} aria-description={countDescription} data-unread={count}><Icon name={icon} />{marker}</Link>;
  return <button type={type} className={cls} onClick={onClick} aria-label={countDescription ? label + ', ' + countDescription.toLowerCase() : label} disabled={disabled}><Icon name={icon} />{marker}</button>;
}

/** Круглая стрелка «назад»: одна на всех страницах. Подпись остаётся для скринридеров. */
export function BackLink({ to, children, className, state, useOrigin = true }: { to: string; children: ReactNode; className?: string; state?: unknown; useOrigin?: boolean }) {
  // если на страницу пришли по ссылке с другой страницы кабинета (например, из уведомления в профиле), «назад» возвращает туда
  const origin = (useLocation().state as { from?: string } | null)?.from;
  // A record-aware caller may have already resolved an obsolete origin against its current server status.
  const from = useOrigin ? origin : undefined;
  return <IconButton icon="back" to={from ?? to} state={from ? undefined : state} label={typeof children === 'string' ? children : 'Назад'} className={cx('trk-back', className)} />;
}

/* ---------- Заголовки и секции ---------- */

export const ShellHeaderActions = createContext<ReactNode>(null);
export const ShellMenuEntry = createContext<'none' | 'desktop' | 'all'>('none');

/** Заголовок страницы: 28 px на компьютере, 24 px на телефоне. Одна h1 на странице. */
export function PageHeader({ title, titleRef, lead, back, close, actions, center, className }: { title: ReactNode; titleRef?: Ref<HTMLHeadingElement>; lead?: ReactNode; back?: { to?: string; onClick?: () => void; label: string; state?: unknown; useOrigin?: boolean }; close?: { to: string; label: string }; actions?: ReactNode; center?: boolean; className?: string }) {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const profileBack = from && /^\/(me|tutor)\/account\/?(?:\?|$)/.test(from) && from.split('?')[0].replace(/\/$/, '') !== location.pathname.replace(/\/$/, '')
    ? { to: from, label: 'Назад в профиль' }
    : undefined;
  const shellEntry = useContext(ShellMenuEntry);
  const hideBack = !profileBack && shellEntry;
  const destination: typeof back = close ? undefined : hideBack === 'all' ? undefined : profileBack ?? back;
  const shellActions = useContext(ShellHeaderActions);
  return (
    <header className={cx('trk-pagehead', className, center && 'center', (close || destination) && 'has-back', profileBack && 'from-profile', destination && hideBack === 'desktop' && 'back-phone')}>
      <div className="trk-pagehead-row">
        {close && <IconButton icon="x" to={close.to} label={close.label} className="trk-back" />}
        {destination && (destination.to ? <BackLink to={destination.to} state={destination.state} useOrigin={destination.useOrigin}>{destination.label}</BackLink> : <IconButton icon="back" label={destination.label} onClick={destination.onClick} className="trk-back" />)}
        <div className="trk-pagehead-text">
          <h1 ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="trh-h1">{title}</h1>
          {lead && <p className="lead">{lead}</p>}
        </div>
        {(actions || shellActions) && <div className="trk-pagehead-actions">{shellActions}{actions}</div>}
      </div>
    </header>
  );
}

/** Секция с заголовком второго уровня: 26 px на компьютере, 23 px на телефоне. */
export function Section({ title, action, lead, children, id, className, ref, tabIndex }: { title?: ReactNode; action?: ReactNode; lead?: ReactNode; children?: ReactNode; id?: string; className?: string; reveal?: boolean; ref?: Ref<HTMLElement>; tabIndex?: number }) {
  const headingId = useId();
  return (
    <section className={cx('trh-sec', className)} id={id} ref={ref} tabIndex={tabIndex} aria-labelledby={title ? headingId : undefined}>
      {(title || action) && (
        <div className="sec-h">
          {title && <h2 id={headingId} className="h2 trh-h2">{title}</h2>}
          {action}
        </div>
      )}
      {lead && <p className="cap">{lead}</p>}
      {children}
    </section>
  );
}

/** Заголовок карточки/блока внутри секции: 18 px. */
export const CardTitle = ({ children }: { children: ReactNode }) => <h3 className="trk-cardtitle">{children}</h3>;

/* ---------- Поверхности ---------- */

export function Card({ children, className, pad = 'md', as = 'div', style }: { children: ReactNode; className?: string; pad?: 'sm' | 'md' | 'lg'; as?: 'div' | 'section' | 'article' | 'aside'; style?: CSSProperties }) {
  const Tag = as;
  return <Tag className={cx('card', 'trk-card', `pad-${pad}`, !className && !style && 'trk-card-default', className)} style={style}>{children}</Tag>;
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('panel', 'trh-panel', className)}>{children}</div>;
}

/* ---------- Статусы и сообщения ---------- */

export type Tone = 'ok' | 'wait' | 'neutral' | 'bad' | 'info';

export function UnreadDot({ label = 'Новое' }: { label?: string }) {
  return <span className="trk-note-dot"><span className="trk-sr">{label}</span></span>;
}

export function Status({ tone, icon, children }: { tone: Tone; icon?: string; children: ReactNode }) {
  return <span className={`st st-${tone}`}>{icon && <Icon name={icon} />}{children}</span>;
}

export function Note({ tone = 'info', icon, children, action }: { tone?: 'info' | 'ok' | 'bad' | 'plain'; icon?: string; children: ReactNode; action?: ReactNode }) {
  const ic = icon ?? (tone === 'ok' ? 'check' : tone === 'bad' ? 'alert' : 'info');
  return (
    <div className={cx('note', tone !== 'info' && tone, 'trk-note')} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon name={ic} />
      <div className="trk-note-text">{children}</div>
      {action && <div className="trk-note-action">{action}</div>}
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, text, actions }: { icon?: string; title: string; text?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty trk-empty">
      <Icon name={icon} />
      <b>{title}</b>
      {text && <span>{text}</span>}
      {actions && <div className="trk-empty-actions">{actions}</div>}
    </div>
  );
}

/** A permanent missing record has a way back; a transient failure keeps Retry. */
export function MissingRecord({ title, to, action, text }: { title: string; to: string; action: string; text?: string }) {
  return <div role="alert" className="tr-route-result tr-route-private">
    <div className="tr-route-card"><h1>{title}</h1>{text && <p>{text}</p>}<Button to={to}>{action}</Button></div>
  </div>;;
}

export function ErrorState({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="empty trk-empty trk-empty-error" role="alert">
      <Icon name="alert" />
      <b>Что-то пошло не так</b>
      <span>{text}</span>
      {onRetry && <div className="trk-empty-actions"><Button variant="line" onClick={onRetry}>Повторить</Button></div>}
    </div>
  );
}

export function Skeleton({ height = 20, width, radius }: { height?: number; width?: number | string; radius?: number }) {
  return <span className="skel trk-skel" style={{ height, width, borderRadius: radius }} aria-hidden="true" />;
}

/** Список-заглушка на время загрузки. */
export function LoadingList({ rows = 3, height = 120 }: { rows?: number; height?: number }) {
  return <section className="trk-stack trk-loading-list" aria-live="polite" aria-busy="true" aria-label="Загрузка">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={height} />)}</section>;
}

/** Показывает загрузку, ошибку или данные запроса. */
export function QueryView<T>({ query, children, loading, empty }: { query: Query<T>; children: (data: T) => ReactNode; loading?: ReactNode; empty?: (data: T) => ReactNode | null }) {
  if (query.error && query.data === undefined) return <ErrorState text={query.error} onRetry={query.reload} />;
  if (query.data === undefined) return <>{loading ?? <LoadingList />}</>;
  const emptyView = empty?.(query.data);
  if (emptyView) return query.error ? <ErrorState text={query.error} onRetry={query.reload} /> : <>{emptyView}</>;
  return <>{query.error && <ErrorState text={query.error} onRetry={query.reload} />}{children(query.data)}</>;
}

/* ---------- Люди ---------- */

export function Avatar({ name, photo, size = 48 }: { name: string; photo?: string | null; size?: number }) {
  if (photo) return <img className="avatar" crossOrigin={publicAvatarCors(photo, import.meta.env.VITE_API_URL, typeof window === 'undefined' ? undefined : window.location.origin)} src={photo} alt="" width={size} height={size} style={{ width: size, height: size }} loading="lazy" />;
  return <span className="avatar trk-avatar-letter" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">{initial(name)}</span>;
}

export function Person({ name, sub, photo, size = 48, right }: { name: string; sub?: ReactNode; photo?: string | null; size?: number; right?: ReactNode }) {
  return (
    <div className="person trk-person">
      <Avatar name={name} photo={photo} size={size} />
      <div className="trk-person-text"><b>{name}</b>{sub && <span>{sub}</span>}</div>
      {right && <div className="trk-person-right">{right}</div>}
    </div>
  );
}

/* ---------- Списки и данные ---------- */

/** Строки «название — значение». */
export function Rows({ rows, boxed }: { rows: ([ReactNode, ReactNode] | [ReactNode, ReactNode, 'block'])[]; boxed?: boolean }) {
  return (
    <div className={cx('trk-rows', boxed && 'boxed')}>
      {rows.map(([k, v, kind], i) => (kind === 'block'
        ? <div className="rowline block" key={i}><span className="muted">{k}</span><p>{v}</p></div>
        : <div className="rowline" key={i}><span className="muted">{k}</span><b>{v}</b></div>))}
    </div>
  );
}

/** Плитки с цифрами (опыт, цена, уроки). */
export function Stats({ items }: { items: [ReactNode, ReactNode][] }) {
  return <div className="stats trk-stats">{items.map(([v, l], i) => <div key={i}><b>{v}</b><span>{l}</span></div>)}</div>;
}

export function Tags({ items }: { items: string[] }) {
  return <div className="trk-tags">{items.map((t) => <span key={t} className="tag">{t}</span>)}</div>;
}

export interface StepItem { title: ReactNode; text?: ReactNode; state?: 'done' | 'current' | 'todo' | 'bad' }

/**
 * Нумерованные шаги с линией (главная, «Для репетиторов», «Что будет дальше»).
 * size="s" — компактный вариант для карточек.
 */
export function Steps({ items, size = 'md', revealOnScroll = true, layout = 'list', icons }: { items: StepItem[]; size?: 'md' | 's'; revealOnScroll?: boolean; /** cards — карточки в ряд на компьютере, список на телефоне. */ layout?: 'list' | 'cards'; icons?: string[] }) {
  const list = useRef<HTMLOListElement>(null);
  const tracked = items.some((item) => item.state != null);
  useEffect(() => {
    if (!revealOnScroll || !list.current || typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const element = list.current;
    element.setAttribute('data-step-reveal', '');
    const threshold = .22;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio < threshold) continue;
        entry.target.setAttribute('data-step-visible', '');
        observer.unobserve(entry.target);
      }
    }, { threshold });
    for (const step of element.children) observer.observe(step);
    return () => observer.disconnect();
  }, [revealOnScroll]);
  return (
    <ol ref={list} className={cx('tl trh-steps', tracked && 'trk-tracked-steps', size === 's' && 's', layout === 'cards' && 'trh-steps-cards')}>
      {items.map((item, index) => (
        <li key={index} className={item.state} aria-current={item.state === 'current' ? 'step' : undefined} style={{ '--i': index } as CSSProperties}>
          <i aria-hidden="true">{item.state === 'done' ? <Icon name="check" /> : index + 1}</i>
          {icons?.[index] && <span className="trh-step-ic" aria-hidden="true"><Icon name={icons[index]} /></span>}
          <div><h3>{item.title}</h3>{item.text && <p>{item.text}</p>}</div>
        </li>
      ))}
    </ol>
  );
}

export function Faq({ items }: { items: [string, ReactNode][] }) {
  const questions = useLiquidLens<HTMLDivElement>('summary');
  return (
    <div {...questions.hostProps} className="faq lg-glide-host">
      {questions.lens}
      {items.map(([q, a]) => (
        <details key={q}><summary>{q}<Icon name="plus" /></summary><p>{a}</p></details>
      ))}
    </div>
  );
}

export function Ticks({ items }: { items: ReactNode[] }) {
  return <ul className="ticks">{items.map((t, i) => <li key={i}><span className="trk-dot" aria-hidden="true" />{t}</li>)}</ul>;
}

export function onChoiceTabKey(event: KeyboardEvent<HTMLButtonElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const list = event.currentTarget.closest('[role="tablist"]');
  if (!list) return;
  const vertical = list.getAttribute('aria-orientation') === 'vertical';
  const previous = vertical ? 'ArrowUp' : 'ArrowLeft';
  const following = vertical ? 'ArrowDown' : 'ArrowRight';
  const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('button[role="tab"]:not(:disabled)'));
  const index = tabs.indexOf(event.currentTarget);
  if (index < 0) return;
  const next = event.key === previous ? (index - 1 + tabs.length) % tabs.length
    : event.key === following ? (index + 1) % tabs.length
    : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
  if (next < 0) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
  return tabs[next];
}

/** A roving tab moved explicitly by the keyboard must retain a visible focus edge. */
export function useRovingTabFocus() {
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  return (button: HTMLButtonElement) => {
    cleanup.current?.();
    if (button.ownerDocument.activeElement !== button) return;
    const events = new AbortController();
    const clear = () => {
      button.removeAttribute('data-roving-focus');
      events.abort();
      cleanup.current = null;
    };
    button.setAttribute('data-roving-focus', '');
    cleanup.current = clear;
    button.addEventListener('blur', clear, { signal: events.signal });
    button.ownerDocument.addEventListener('pointerdown', clear, { capture: true, signal: events.signal });
  };
}

/** Сегментный переключатель: одна форма для всех пар состояний. Выбранный сегмент — переезжающая подложка. */
export function Tabs<T extends string>({ items, value, onChange, wide, vertical, reserveLabelWidth = !wide }: { items: { value: T; label: string; count?: number; icon?: string }[]; value: T; onChange: (v: T) => void; wide?: boolean; vertical?: boolean; reserveLabelWidth?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const markKeyboardFocus = useRovingTabFocus();
  const [pointerFocus, setPointerFocus] = useState(false);
  useEffect(() => {
    if (!pointerFocus) return;
    // A tap on an already-focused button may retain :focus-visible in
    // Chromium. Reset the pointer modality as soon as keyboard input resumes,
    // including Tab from a different control.
    const reset = () => setPointerFocus(false);
    document.addEventListener('keydown', reset, { capture: true, once: true });
    return () => document.removeEventListener('keydown', reset, true);
  }, [pointerFocus]);
  const [preview, setPreview] = useState<T | null>(null);
  const indicator = useSlidingIndicator(host, preview === null ? 'button[aria-selected="true"]' : 'button[data-preview]', [value, preview, items.length]);
  const pill = useRef<HTMLSpanElement>(null);
  const lensId = 'choice-glass-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const previousIndex = useRef(items.findIndex((item) => item.value === value));
  const index = items.findIndex((item) => item.value === value);
  useLayoutEffect(() => {
    const previous = previousIndex.current;
    previousIndex.current = index;
    const element = pill.current;
    if (!element || previous < 0 || index < 0 || previous === index || vertical || reducedMotion()) return;
    const distance = Math.abs(index - previous) * element.offsetWidth;
    const animation = element.animate(rubberPillFrames(index - previous, distance), {
      duration: 420, easing: 'cubic-bezier(.22,.65,.25,1)',
    });
    return () => animation.cancel();
  }, [index, vertical]);
  const drag = useLensDrag({
    selector: 'button[role="tab"]', active: '[aria-selected="true"]', vertical,
    onStart: () => setPreview(null),
    onSelect: element => {
      const next = items[Number(element.dataset.tabIndex)];
      // Use the real target, including nonadjacent tabs.
      if (next && next.value !== value) onChange(next.value);
    },
  });
  return (
    <div
      ref={host}
      className={cx('seg trk-tabs trk-seg', wide && 'wide', vertical && 'vertical', (indicator || drag.dragging) && 'has-pill', drag.dragging && 'is-dragging')}
      role="tablist"
      aria-orientation={vertical ? "vertical" : undefined}
      style={drag.style ?? indicator}
      {...drag.handlers}
      data-pointer-focus={pointerFocus ? '' : undefined}
      onPointerDownCapture={(event) => {
        if (event.isPrimary && event.button === 0) setPointerFocus(true);
      }}
      onKeyDownCapture={() => { setPointerFocus(false); setPreview(null); }}
      onPointerLeave={() => { setPreview(null); drag.handlers.onPointerLeave(); }}
    >
      <DesktopLens id={lensId} compact="adaptive" elementRef={pill} />
      <span ref={pill} className="trk-seg-pill" aria-hidden="true" />
      {items.map((item, tabIndex) => (
        <button key={item.value} data-tab-index={tabIndex} data-preview={preview === item.value ? "" : undefined} onPointerEnter={(event) => { if (event.pointerType !== "touch" && !drag.dragging) setPreview(item.value); }} type="button" role="tab" aria-selected={item.value === value} tabIndex={item.value === value || (index < 0 && item.value === items[0]?.value) ? 0 : -1} className={item.value === value ? 'on' : undefined} onKeyDown={(event) => {
            const next = onChoiceTabKey(event);
            if (next) markKeyboardFocus(next);
          }} onClick={() => { setPreview(null); onChange(item.value); }}>
          {item.icon && <Icon name={item.icon} />}
          {reserveLabelWidth ? (
            <span className="trk-tab-copy">
              <span className="trk-tab-reserve" aria-hidden="true">{item.label}</span>
              <span className="trk-tab-text">{item.label}</span>
            </span>
          ) : item.label}
          {item.count ? <span className="cnt2">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Общее поле поиска: значок, поле и, если нужно, кнопка «Найти». Одно на каталог, сообщения и списки. */
export function SearchField({ value, onChange, onSubmit, placeholder, label, submitLabel, submitIconLabel, disabled, submitDisabled, className, nativeDraft }: { value: string; onChange: (v: string) => void; onSubmit?: (v: string) => void; placeholder: string; label: string; submitLabel?: string; submitIconLabel?: string; disabled?: boolean; submitDisabled?: boolean; className?: string; nativeDraft?: Ref<HTMLInputElement> }) {
  const [initialDraft] = useState(value);
  return (
    <form className={cx('search trk-search', className)} onSubmit={(event) => {
      event.preventDefault();
      if (disabled || submitDisabled || !onSubmit) return;
      const query = new FormData(event.currentTarget).get('query');
      if (typeof query === 'string') onSubmit(query.trim());
    }}>
      {submitIconLabel && onSubmit
        ? <button className="trk-search-submit" disabled={disabled||submitDisabled} type="submit" aria-label={submitIconLabel}><Icon name="search" /></button>
        : <Icon name="search" />}
      <input ref={nativeDraft} className="ym-disable-keys trh-search-input" type="search" disabled={disabled} autoComplete="off" name="query" aria-label={label} placeholder={placeholder} maxLength={200}
        value={nativeDraft ? undefined : value} defaultValue={nativeDraft ? initialDraft : undefined}
        onInput={nativeDraft ? (event) => onChange(event.currentTarget.value) : undefined}
        onChange={!nativeDraft ? (event) => onChange(event.currentTarget.value) : undefined} />
      {value && <button type="button" className="trk-search-clear" disabled={disabled} aria-label="Очистить" onClick={(event) => {
        const field = event.currentTarget.form?.elements.namedItem('query');
        if (nativeDraft && field instanceof HTMLInputElement) field.value = '';
        onChange('');
        onSubmit?.('');
        // A keyboard-activated clear button is removed immediately. Restore the
        // user's typing location; pointer/touch clearing must not summon a keyboard.
        if (event.detail === 0 && field instanceof HTMLInputElement && field.isConnected) field.focus({ preventScroll: true });
      }}><Icon name="x" /></button>}
      {submitLabel && <Button type="submit" disabled={disabled||submitDisabled} size="s">{submitLabel}</Button>}
    </form>
  );
}

/** Прогресс многошагового мастера. */
export function WizardProgress({ step, total, label }: { step: number; total: number; label?: string }) {
  return (
    <div className="trk-progress">
      <progress className="trk-sr" aria-label={label ?? 'Заполнение формы'} value={step} max={total} aria-valuetext={`Шаг ${step} из ${total}`} />
      {label && <span className="mini">{label}</span>}
      <div className="prog" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < step ? 'on' : undefined} />)}</div>
    </div>
  );
}

/* ---------- Формы ---------- */

interface FieldShell { label?: ReactNode; hint?: ReactNode; error?: string | null; right?: ReactNode; labelAction?: ReactNode }

function FieldWrap({ id, label, hint, error, labelAction, children }: FieldShell & { id: string; children: ReactNode }) {
  return (
    <div className={cx('field-row trk-field', error && 'has-error')}>
      {(label || labelAction) && <div className="trk-label-row">{label && <label className="label" htmlFor={id}>{label}</label>}{labelAction}</div>}
      {children}
      {error ? <span className="trk-error" id={`${id}-err`}>{error}</span> : hint ? <span className="muted sm" id={`${id}-hint`}>{hint}</span> : null}
    </div>
  );
}

export function TextField({ label, hint, error, right, labelAction, id, ...input }: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap id={fid} label={label} hint={hint} error={error} labelAction={labelAction}>
      <div className="field ink trk-input-box">
        <input id={fid} className="trk-input" aria-invalid={error ? true : undefined} aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined} {...input} />
        {right}
      </div>
    </FieldWrap>
  );
}

export function PasswordField({ noStrength, ...props }: FieldShell & InputHTMLAttributes<HTMLInputElement> & { noStrength?: boolean }) {
  const [shown, setShown] = useState(false);
  const value = typeof props.value === 'string' ? props.value : '';
  const showStrength = !noStrength && props.autoComplete === 'new-password' && value.length > 0;
  const score = value.length < 8 ? 1 : value.length < 12 ? 2 : 3 + Number(new Set(value).size >= 8 && /[^\p{L}\s]/u.test(value));
  const strength = ['Короткий пароль', 'Можно сделать длиннее', 'Длинный пароль', 'Длинный пароль с разными символами'][score - 1];
  return (
    <div className="trk-password">
      <TextField
        {...props}
        type={shown ? 'text' : 'password'}
        right={<button type="button" className="trk-eye" onPointerDown={(e) => e.preventDefault()} onClick={() => setShown((v) => !v)} aria-label={shown ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={shown}><Icon name={shown ? 'eye-off' : 'eye'} /></button>}
      />
      {showStrength && <div className="trk-password-strength">
        <meter min={0} max={4} value={score} aria-label="Стойкость пароля" aria-valuetext={strength} />
        <span className="muted sm">{strength}</span>
      </div>}
    </div>
  );
}

export function TextArea({ label, hint, error, labelAction, id, ...area }: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap id={fid} label={label} hint={hint} error={error} labelAction={labelAction}>
      <div className="field area ink trk-input-box"><textarea id={fid} className="trk-input" aria-invalid={error ? true : undefined} aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined} rows={4} {...area} /></div>
    </FieldWrap>
  );
}

export function SelectField({ label, hint, error, options, id, ...select }: FieldShell & SelectHTMLAttributes<HTMLSelectElement> & { options: (string | { value: string; label: string })[] }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap id={fid} label={label} hint={hint} error={error}>
      <div className="field ink trk-input-box trk-select">
        <select id={fid} className="trk-input" aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined} {...select}>
          {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
        </select>
        <Icon name="down" />
      </div>
    </FieldWrap>
  );
}

type CheckboxAttributes = Pick<InputHTMLAttributes<HTMLInputElement>, 'name' | 'disabled' | 'aria-invalid' | 'aria-describedby'>;

export function Checkbox({ checked, onChange, children, ...input }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode } & CheckboxAttributes) {
  return (
    <label className={cx('chk trk-check', checked && 'on')}>
      <input type="checkbox" className="trk-sr" checked={checked} onChange={(e) => onChange(e.target.checked)} {...input} />
      <i aria-hidden="true"><Icon name="check" /></i>
      <span>{children}</span>
    </label>
  );
}

export function Switch({ checked, onChange, title, text, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: ReactNode; text?: ReactNode; disabled?: boolean }) {
  // Retain the native checkbox for label taps, Space and accessibility. Only
  // a deliberate horizontal gesture on its visible track takes over a click.
  const gesture = useRef<{ id: number; x: number; y: number; travel: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [offset, setOffset] = useState<number | null>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const stop = () => { gesture.current = null; setOffset(null); };
  useEffect(() => {
    const resetFrame = disabled ? window.requestAnimationFrame(stop) : 0;
    if (disabled) gesture.current = null;
    const move = (event: PointerEvent) => {
      const g = gesture.current;
      if (!g || disabled || g.id !== event.pointerId) return;
      const dx = event.clientX - g.x, dy = event.clientY - g.y;
      if (!g.moved && Math.abs(dx) < Math.max(5, Math.abs(dy))) return;
      g.moved = true;
      // The thumb travels between 0 and 1, independently of CSS zoom.
      setOffset(Math.max(0, Math.min(1, Number(checked) + dx / g.travel)));
    };
    const finish = (event: PointerEvent) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      stop();
      if (!g.moved) return;
      // The label's synthetic click must not undo the committed drag.
      swallowClick.current = true;
      if (disabled) return;
      const bounds = trackRef.current ? lensViewportRect(trackRef.current) : null;
      if (!bounds || event.clientY < bounds.top - 20 || event.clientY > bounds.bottom + 20) return;
      const next = Number(checked) + (event.clientX - g.x) / g.travel >= .5;
      if (next !== checked) onChange(next);
    };
    const cancel = (event: PointerEvent) => { if (gesture.current?.id === event.pointerId) stop(); };
    // Listen only to a gesture begun on this thumb; the native touch capture
    // and pan-y cancellation can work without explicitly recapturing pointers.
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', stop);
    return () => {
      if (resetFrame) window.cancelAnimationFrame(resetFrame);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', stop);
    };
  }, [checked, disabled, onChange]);
  return (
    <label className="trk-switch-row" onPointerDownCapture={() => { swallowClick.current = false; }}
      onClickCapture={e => {
        if (!swallowClick.current || e.detail === 0) return;
        swallowClick.current = false;
        e.preventDefault(); e.stopPropagation();
      }}>
      <span className="trk-switch-text"><b>{title}</b>{text && <span className="muted sm">{text}</span>}</span>
      <input type="checkbox" role="switch" aria-checked={checked} className="trk-sr" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span ref={trackRef} className={cx('switch', checked && 'on')} aria-hidden="true"
        data-dragging={!disabled && offset !== null ? '' : undefined}
        style={offset === null ? undefined : {'--switch-progress': offset} as CSSProperties}
        onPointerDown={e => {
          if (disabled || !e.isPrimary || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
          if (e.pointerType === 'mouse') e.preventDefault(); // do not select page text during a drag
          setOffset(null);
          const track = e.currentTarget;
          const style = getComputedStyle(track);
          const distance = track.offsetWidth - parseFloat(style.getPropertyValue('--switch-knob')) - 2 * parseFloat(style.getPropertyValue('--switch-inset'));
          if (!(distance > 0) || track.offsetWidth <= 0) return;
          const travel = distance * lensViewportRect(track).width / track.offsetWidth;
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, travel, moved: false };
        }}
        onPointerCancel={stop}
        onLostPointerCapture={e => { if (e.target === e.currentTarget) stop(); }}
      />
    </label>
  );
}

/** Выбор вариантов пилюлями: один (radio) или несколько (multiple). */
type ChipOption<T extends string> = T | { value: T; label: string; hint?: string };
type OptionChipsProps<T extends string> = { options: ChipOption<T>[]; label?: ReactNode; isDisabled?: (value: T) => boolean } & (
  | { multiple: true; value: T[]; onChange: (v: T[]) => void }
  | { multiple?: false; value: T | null; onChange: (v: T) => void }
);

export function OptionChips<T extends string>(props: OptionChipsProps<T>) {
  const { options, label } = props;
  const selected = (v: T) => (props.multiple ? props.value.includes(v) : props.value === v);
  const toggle = (v: T) => {
    if (!props.multiple) return props.onChange(v);
    props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
  };
  return (
    <fieldset className="field-row trk-fieldset">
      {label && <legend className="label">{label}</legend>}
      <div className="optrow trk-option-chips">
        {options.map((o) => {
          const item = typeof o === 'string' ? { value: o, label: o } : o;
          return (
            <button key={item.value} type="button" className={cx('opt', props.multiple && 'ck', selected(item.value) && 'on')} disabled={props.isDisabled?.(item.value)} aria-pressed={selected(item.value)} onClick={() => toggle(item.value)}>
              {item.label}{'hint' in item && item.hint ? <small>{item.hint}</small> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export interface ChoiceOption<T extends string> { value: T; title: string; text?: ReactNode; icon?: string }

/** Крупные карточки выбора (роль, онбординг, причина). Выбранная — с графитовой обводкой. */
export function ChoiceCards<T extends string>({ options, value, onChange, columns = 2, label, legendRef, disabled = false, glass = false }: { options: ChoiceOption<T>[]; disabled?: boolean; value: T | null; onChange: (v: T) => void; columns?: 1 | 2 | 3; label?: string; legendRef?: Ref<HTMLLegendElement>; glass?: boolean }) {
  const name = useId();
  const rows = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const optics = `radio-optics-${name.replace(/[^a-z0-9_-]/gi, '')}`;
  const indicator = useSlidingIndicator(rows, '.trk-choice.on', [value, glass, options.length]);
  const choices = options.map((o) => (
    <label key={o.value} className={cx('trk-choice', value === o.value && 'on')}>
      <input type="radio" className="trk-sr" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
      {o.icon && <span className="ic-sq"><Icon name={o.icon} /></span>}
      <span className="trk-choice-text"><b>{o.title}</b>{o.text && <span>{o.text}</span>}</span>
    </label>
  ));
  return (
    <fieldset disabled={disabled} className={cx('trk-choices trk-fieldset', `c${columns}`)}>
      {label && <legend ref={legendRef} className={legendRef ? "trk-cardtitle" : "trk-sr"} tabIndex={legendRef ? -1 : undefined}>{label}</legend>}
      {glass ? <div ref={rows} className="trk-choices-glass" style={indicator}>
        <span className="trk-choice-optic" ref={lens} aria-hidden="true" />
        <DesktopLens id={optics} elementRef={lens} compact="adaptive" />
        {choices}
      </div> : choices}
    </fieldset>
  );
}

/** Ошибка формы целиком (под кнопкой отправки). */
export const FormError = ({ error }: { error: string | null | undefined }) => (error ? <Note tone="bad">{error}</Note> : null);

/** Разделитель «или по почте». */
export const Divider = ({ children }: { children?: ReactNode }) => <div className="divider">{children}</div>;

/** Круглая стрелка «смотреть все» рядом с заголовком секции. */
export function ArrowLink({ to, label }: { to: string; label: string }) {
  return <IconButton icon="arrow" label={label} to={to} />;
}

/** Выбор файла: кнопка-метка с настоящим input[type=file] внутри (работает с клавиатуры). */
export function FilePick({ children, accept, onPick, loading, disabled, icon = 'upload', round, preview }: { children: ReactNode; accept?: string; onPick: (file: File) => void; loading?: boolean; disabled?: boolean; icon?: string; round?: 'add' | 'edit'; preview?: ReactNode }) {
  const input = <input type="file" className="trk-sr" accept={accept} disabled={disabled || loading} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPick(file); }} />;
  if (preview) return <label className="trk-filepick trk-filepick-preview">{input}<span className="trk-sr">{children}</span>{preview}</label>;
  if (round) {
    return (
      <label className={cx('trk-iconbtn trk-filepick-round', round === 'add' ? 'trk-addbtn' : 'trk-round', loading && 'is-loading')} title={typeof children === 'string' ? children : undefined}>
        {input}
        <span className="trk-sr">{children}</span><Icon name={loading ? 'clock' : icon} />
      </label>
    );
  }
  return (
    <label className={cx('btn btn-line trk-filepick', loading && 'is-loading')}>
      {input}
      <span aria-live="polite">{loading ? 'Загружаем…' : children}</span>
    </label>
  );
}

/** Оценка звёздами для чтения: 4,5 из 5 показывается четырьмя заполненными и подписью. */
export function Stars({ value, label }: { value: number; label?: boolean }) {
  return (
    <span className="trk-stars">
      <span className="sr-only">Оценка {value} из 5</span>
      {[1, 2, 3, 4, 5].map((n) => <Icon key={n} name={n <= Math.round(value) ? 'star-on' : 'star'} />)}
      {label && <b>{String(value).replace('.', ',')}</b>}
    </span>
  );
}

const RATING_WORDS = ['', 'Ужасно', 'Плохо', 'Нормально', 'Хорошо', 'Отлично'];

/** Выбор оценки от 1 до 5: радиогруппа со звёздами, стрелки и Tab работают как у обычных радио. */
export function RatingInput({ value, onChange, label = 'Оценка', error }: { value: number; onChange: (v: number) => void; label?: string; error?: string }) {
  const name = useId();
  return (
    <fieldset className={cx('field-row trk-fieldset', error && 'has-error')}>
      <legend className="label">{label}</legend>
      <div className="trk-rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={cx('trk-rating-star', n <= value && 'on')}>
            <input type="radio" name={name} value={n} aria-describedby={error ? `${name}-err` : undefined} checked={value === n} onChange={() => onChange(n)} aria-label={`${n} из 5, ${RATING_WORDS[n].toLowerCase()}`} />
            <Icon name={n <= value ? 'star-on' : 'star'} />
          </label>
        ))}
        <span className="trk-rating-word" aria-live="polite">{RATING_WORDS[value] ?? ''}</span>
      </div>
      {error && <span className="trk-error" id={`${name}-err`} role="alert">{error}</span>}
    </fieldset>
  );
}
