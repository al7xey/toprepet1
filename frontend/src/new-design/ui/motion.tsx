import { lensLayoutBox } from './lens-drag';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { Icon } from './icon';

/**
 * Анимированные элементы по мотивам каталога designbookmark.com/motion.
 * Правило для всех: содержимое видно сразу, анимация только украшает. При prefers-reduced-motion — статичный вид.
 */

const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(' ');

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

/** true, когда элемент впервые попал в область видимости. */
export function useInView<T extends Element>(ref: RefObject<T | null>, threshold = .25) {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold });
    io.observe(node);
    return () => io.disconnect();
  }, [ref, seen, threshold]);
  return seen;
}

/** Word roll: слова сменяют друг друга, прокручиваясь по вертикали. Для скринридера — первое слово. */
export function WordRoll({ words, interval = 2200, className }: { words: string[]; interval?: number; className?: string }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (words.length < 2 || reducedMotion()) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % words.length), interval);
    return () => window.clearInterval(timer);
  }, [words.length, interval]);
  return (
    <span className={cx('mo-roll', className)}>
      <span className="trk-sr">{words[0]}</span>
      <span className="mo-roll-box" aria-hidden="true">
        {words.map((word, i) => {
          const offset = (i - index + words.length) % words.length;
          const state = offset === 0 ? 'on' : offset === words.length - 1 ? 'out' : 'in';
          return <span key={word} className={`mo-roll-word ${state}`}>{word}</span>;
        })}
      </span>
    </span>
  );
}

/** Marker text: графитовый маркер проходит под словами, когда блок появился на экране. */
export function Marker({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, .6);
  return <span ref={ref} className={cx('mo-marker', seen && 'on')}>{children}</span>;
}

/** Stat card: число досчитывается, когда карточка попала в кадр. Если она уже видна при загрузке — сразу итог. */
export function CountUp({ value, format = (n) => n.toLocaleString('ru-RU'), duration = 1100 }: { value: number; format?: (n: number) => string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  // итог виден всегда; досчёт запускается, только когда карточка впервые въезжает в кадр
  const [counting, setCounting] = useState<number | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !value || reducedMotion() || typeof IntersectionObserver === 'undefined') return;
    const r = node.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) return;
    let frame = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        setCounting(t < 1 ? Math.round(value * (1 - Math.pow(1 - t, 3))) : null);
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }, { threshold: .4 });
    io.observe(node);
    return () => { io.disconnect(); cancelAnimationFrame(frame); };
  }, [value, duration]);
  return <span ref={ref} className="tn">{format(counting ?? value)}</span>;
}

export function StatCard({ value, label, icon, format, prefix, suffix }: { value: number; label: ReactNode; icon?: string; format?: (n: number) => string; prefix?: string; suffix?: string }) {
  return (
    <div className="mo-stat">
      {icon && <span className="mo-stat-ic"><Icon name={icon} /></span>}
      <b>{prefix}<CountUp value={value} format={format} />{suffix}</b>
      <span>{label}</span>
    </div>
  );
}

/** Бегущая строка. Пауза при наведении, при уменьшенном движении — обычный перенос. */
export function Marquee({ items, label }: { items: { icon: string; text: string }[]; label: string }) {
  const row = (hidden?: boolean) => (
    <ul className="mo-marquee-row" aria-hidden={hidden || undefined}>
      {items.map((item) => <li key={item.text}><Icon name={item.icon} />{item.text}</li>)}
    </ul>
  );
  return (
    <section className="mo-marquee" aria-label={label}>
      <div className="mo-marquee-track">{row()}{row(true)}</div>
    </section>
  );
}

/** Magnetic button: обёртка слегка тянется за курсором. Только мышь, только без уменьшения движения. */
export function Magnetic({ children, strength = .22, className }: { children: ReactNode; strength?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const move = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const node = ref.current;
    if (!node || e.pointerType !== 'mouse' || !finePointer() || reducedMotion()) return;
    const r = node.getBoundingClientRect();
    node.style.setProperty('--mx', `${(e.clientX - r.left - r.width / 2) * strength}px`);
    node.style.setProperty('--my', `${(e.clientY - r.top - r.height / 2) * strength}px`);
  };
  const leave = () => { ref.current?.style.setProperty('--mx', '0px'); ref.current?.style.setProperty('--my', '0px'); };
  return <span ref={ref} className={cx('mo-magnet', className)} onPointerMove={move} onPointerLeave={leave}>{children}</span>;
}

/** Parallax tilt: карточка наклоняется за курсором. */
export function useTilt<T extends HTMLElement>(max = 6) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !finePointer() || reducedMotion()) return;
    const move = (e: PointerEvent) => {
      const r = node.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - .5;
      const y = (e.clientY - r.top) / r.height - .5;
      node.style.setProperty('--rx', `${(-y * max).toFixed(2)}deg`);
      node.style.setProperty('--ry', `${(x * max).toFixed(2)}deg`);
      node.style.setProperty('--gx', `${((x + .5) * 100).toFixed(1)}%`);
      node.style.setProperty('--gy', `${((y + .5) * 100).toFixed(1)}%`);
      node.dataset.tilt = '';
    };
    const leave = () => { node.style.setProperty('--rx', '0deg'); node.style.setProperty('--ry', '0deg'); delete node.dataset.tilt; };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', leave);
    return () => { node.removeEventListener('pointermove', move); node.removeEventListener('pointerleave', leave); };
  }, [max]);
  return ref;
}

/** Notification stack: стеклянные уведомления сменяют друг друга стопкой. */
export function NotificationStack({ items, interval = 2800, className }: { items: { icon: string; title: string; text: string; tone?: 'accent' | 'ok' }[]; interval?: number; className?: string }) {
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (items.length < 2 || reducedMotion()) return;
    const timer = window.setInterval(() => setTop((i) => (i + 1) % items.length), interval);
    return () => window.clearInterval(timer);
  }, [items.length, interval]);
  return (
    <div className={cx('mo-stack', className)} aria-hidden="true">
      {items.map((item, i) => {
        const pos = (i - top + items.length) % items.length;
        return (
          <div key={item.title} className={cx('mo-stack-card lg-glass', item.tone)} style={{ '--pos': pos } as CSSProperties} data-pos={pos}>
            <span className="mo-stack-ic"><Icon name={item.icon} /></span>
            <span className="mo-stack-text"><b>{item.title}</b><span>{item.text}</span></span>
          </div>
        );
      })}
    </div>
  );
}

/** Три прыгающие точки «собеседник печатает». */
export const TypingDots = ({ label = 'Печатает' }: { label?: string }) => <output className="mo-typing"><span className="trk-sr">{label}</span><i /><i /><i /></output>;

/** Мини-переписка: сообщения появляются по очереди с «печатает…», потом сценарий повторяется. Первое сообщение видно сразу. */
export function ChatPreview({ peer, photo, messages }: { peer: string; photo?: string; messages: { mine?: boolean; text: string; time: string }[] }) {
  const [count, setCount] = useState(() => (reducedMotion() ? messages.length : 1));
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (reducedMotion()) return;
    let alive = true;
    const timers: number[] = [];
    const run = (n: number) => {
      if (!alive) return;
      if (n >= messages.length) { timers.push(window.setTimeout(() => { if (alive) { setCount(1); run(1); } }, 3600)); return; }
      const peerTurn = !messages[n].mine;
      if (peerTurn) setTyping(true);
      timers.push(window.setTimeout(() => { if (!alive) return; setTyping(false); setCount(n + 1); run(n + 1); }, peerTurn ? 1500 : 1100));
    };
    run(1);
    return () => { alive = false; timers.forEach((t) => window.clearTimeout(t)); };
  }, [messages]);
  return (
    <figure className="mo-chat">
      <figcaption className="trk-sr">Пример переписки с репетитором {peer}</figcaption>
      <div className="mo-chat-head lg-glass">
        {photo ? <img src={photo} alt="" /> : <span className="mo-chat-ava" />}
        <span><b>{peer}</b><small>{typing ? 'печатает…' : 'в сети'}</small></span>
        <Icon name="video" />
      </div>
      <div className="mo-chat-body">
        {messages.slice(0, count).map((m, i) => (
          <div key={i} className={cx('mo-chat-msg', m.mine ? 'out' : 'in')}><span>{m.text}</span><small>{m.time}{m.mine && <Icon name="ticks" />}</small></div>
        ))}
        {typing && <div className="mo-chat-msg in mo-chat-typing"><TypingDots /></div>}
      </div>
      <div className="mo-chat-compose lg-glass" aria-hidden="true"><span>Сообщение</span><span className="mo-chat-send"><Icon name="send" /></span></div>
    </figure>
  );
}

/** Fan cards: веер из карточек, раскрывается при наведении. */
export function FanCards({ cards }: { cards: { photo: string; name: string; sub: string }[] }) {
  return (
    <div className="mo-fan" aria-hidden="true">
      {cards.slice(0, 3).map((c, i) => (
        <figure key={c.name} className="mo-fan-card" style={{ '--i': i - 1 } as CSSProperties}>
          <img src={c.photo} alt="" loading="lazy" />
          <figcaption className="lg-glass"><b>{c.name}</b><span>{c.sub}</span></figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Pagination dots для ленты с прокруткой: точка-пилюля растягивается на текущем экране. */
export function CarouselDots({ selector, count }: { selector: string; count: number }) {
  const ref = useRef<HTMLFieldSetElement>(null);
  const [active, setActive] = useState(0);
  const [pages, setPages] = useState(count);
  useEffect(() => {
    const host = ref.current?.parentElement?.querySelector<HTMLElement>(selector);
    if (!host) return;
    const update = () => {
      const max = host.scrollWidth - host.clientWidth;
      const n = Math.max(1, Math.min(count, Math.ceil(host.scrollWidth / Math.max(1, host.clientWidth * .62))));
      setPages(n);
      setActive(max <= 0 ? 0 : Math.round((host.scrollLeft / max) * (n - 1)));
    };
    update();
    host.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => { host.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, [selector, count]);
  const go = (i: number) => {
    const host = ref.current?.parentElement?.querySelector<HTMLElement>(selector);
    if (!host) return;
    host.scrollTo({ left: (host.scrollWidth - host.clientWidth) * (pages > 1 ? i / (pages - 1) : 0), behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  if (pages < 2) return <fieldset ref={ref} hidden />;
  return (
    <fieldset ref={ref} className="mo-dots">
      <legend className="trk-sr">Страницы подборки</legend>
      {Array.from({ length: pages }, (_, i) => <button key={i} type="button" className={i === active ? 'on' : undefined} aria-label={`Экран ${i + 1}`} aria-current={i === active || undefined} onClick={() => go(i)} />)}
    </fieldset>
  );
}

/** Step progress: шаги с заполняющейся линией. */
export function StepProgress({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="mo-steps" style={{ '--n': steps.length, '--p': Math.min(current, steps.length - 1) / Math.max(1, steps.length - 1) } as CSSProperties} aria-label={`Шаг ${current + 1} из ${steps.length}`}>
      {steps.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'cur' : undefined} aria-current={i === current ? 'step' : undefined}>
          <i>{i < current ? <Icon name="check" /> : i + 1}</i><span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** Slide to confirm: протяните ручку вправо. С клавиатуры — Enter или пробел на ручке. */
export function SlideToConfirm({ label, doneLabel = 'Готово', onConfirm, disabled, pending }: { label: string; doneLabel?: string; onConfirm: () => void | Promise<unknown>; disabled?: boolean; pending?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState<{ id: number; start: number } | null>(null);
  const [done, setDone] = useState(false);
  const [range, setRange] = useState(200);
  const max = () => { const t = track.current; return t ? t.clientWidth - 64 : 200; };
  const confirm = async () => {
    if (disabled || pending || done) return;
    setRange(max()); setX(max()); setDone(true);
    try { await onConfirm(); } finally { window.setTimeout(() => { setDone(false); setX(0); }, 900); }
  };
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || pending || done) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
    setRange(max());
    setDrag({ id: e.pointerId, start: e.clientX - x });
  };
  const move = (e: ReactPointerEvent<HTMLButtonElement>) => { if (drag?.id === e.pointerId) setX(Math.max(0, Math.min(max(), e.clientX - drag.start))); };
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (drag?.id !== e.pointerId) return;
    setDrag(null);
    if (x > max() * .82) void confirm(); else setX(0);
  };
  const key = (e: KeyboardEvent<HTMLButtonElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void confirm(); } };
  const progress = Math.min(1, x / Math.max(1, range));
  return (
    <div ref={track} className={cx('mo-slide', drag && 'drag', (done || pending) && 'done', disabled && 'off')} style={{ '--x': `${x}px`, '--p': progress } as CSSProperties}>
      <span className="mo-slide-fill" aria-hidden="true" />
      <span className="mo-slide-label" aria-hidden="true">{done || pending ? doneLabel : label}</span>
      <button type="button" className="mo-slide-knob" aria-label={label} disabled={disabled} aria-busy={pending || undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { setDrag(null); setX(0); }} onKeyDown={key} onClick={(e) => { if (e.detail === 0) void confirm(); }}>
        <Icon name={done || pending ? 'check' : 'right'} />
      </button>
    </div>
  );
}

/** Boarding pass: билет записи с отрывной линией и параллаксом. */
export function Ticket({ day, month, weekday, time, title, rows, status, photo }: { day: string; month: string; weekday: string; time: string; title: ReactNode; rows: [string, ReactNode][]; status?: ReactNode; photo?: string | null }) {
  const ref = useTilt<HTMLDivElement>(5);
  return (
    <div ref={ref} className="mo-ticket">
      <div className="mo-ticket-date">
        <span className="mo-ticket-wd">{weekday}</span>
        <b>{day}</b>
        <span>{month}</span>
        <span className="mo-ticket-time tn">{time}</span>
      </div>
      <div className="mo-ticket-perf" aria-hidden="true" />
      <div className="mo-ticket-body">
        <div className="mo-ticket-head">{photo && <img src={photo} alt="" />}<b>{title}</b></div>
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {status && <div className="mo-ticket-status">{status}</div>}
      </div>
    </div>
  );
}

/** Burst: короткая вспышка частиц вокруг значка успеха. */
export function SuccessBurst({ icon = 'check' }: { icon?: string }) {
  return (
    <span className="mo-burst" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--a': `${i * 45}deg` } as CSSProperties} />)}
      <span className="mo-burst-core"><Icon name={icon} /></span>
    </span>
  );
}

/**
 * Скользящий индикатор для сегментов и меню: подложка переезжает под выбранный пункт.
 * host — контейнер, active — селектор выбранного пункта внутри него.
 */
export function useSlidingIndicator(host: RefObject<HTMLElement | null>, active: string, deps: unknown[], rectBased = false) {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => {
      const cur = el.querySelector<HTMLElement>(active);
      if (!cur) { setBox(null); return; }
      const next=rectBased?lensLayoutBox(el,cur):{x:cur.offsetLeft,y:cur.offsetTop,w:cur.offsetWidth,h:cur.offsetHeight};
      if (!next.w || !next.h) return;
      setBox(previous=>previous&&previous.x===next.x&&previous.y===next.y&&previous.w===next.w&&previous.h===next.h?previous:next);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    if (typeof ResizeObserver === 'undefined') return () => cancelAnimationFrame(raf);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const cur = el.querySelector<HTMLElement>(active);
    if (cur) ro.observe(cur);
    if(rectBased){for(const row of el.querySelectorAll<HTMLElement>('a[data-menu-index]'))ro.observe(row);}
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return box ? ({ '--ix': `${box.x}px`, '--iy': `${box.y}px`, '--iw': `${box.w}px`, '--ih': `${box.h}px` } as CSSProperties) : undefined;
}

/**
 * Появление блоков с [data-reveal] при прокрутке. Блоки, которые уже видны при открытии страницы,
 * не анимируются — так содержимое никогда не моргает.
 */
export function useRevealOnScroll(key: string) {
  useEffect(() => {
    if (reducedMotion() || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute('data-revealed', '');
        io.unobserve(entry.target);
      }
    }, { threshold: .12, rootMargin: '0px 0px -40px 0px' });
    const scan = () => {
      document.querySelectorAll<HTMLElement>('.tr [data-reveal]:not([data-reveal-seen])').forEach((node) => {
        node.setAttribute('data-reveal-seen', '');
        const r = node.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) return;
        io.observe(node);
      });
    };
    const frame = requestAnimationFrame(scan);
    const mo = new MutationObserver(() => scan());
    const root = document.querySelector('.tr');
    if (root) mo.observe(root, { childList: true, subtree: true });
    return () => { cancelAnimationFrame(frame); io.disconnect(); mo.disconnect(); };
  }, [key]);
}

/** Rubber Dock: the leading edge stretches during travel and settles on the new item. */
export function rubberPillFrames(direction: number, travel: number): Keyframe[] {
  const edge = direction > 0 ? 'left center' : 'right center';
  const stretch = Math.min(.12, travel / 800);
  return [
    { scale: '1 1', transformOrigin: edge, offset: 0 },
    { scale: `${1 + stretch} .95`, transformOrigin: edge, offset: .32 },
    { scale: '.995 1.005', transformOrigin: edge, offset: .78 },
    { scale: '1 1', transformOrigin: edge, offset: 1 },
  ];
}
