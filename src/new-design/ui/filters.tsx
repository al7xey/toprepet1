import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { rub } from '../lib/format';
import { Icon } from './icon';

/** Выпадающее меню фильтра из белого стекла. */
export function Dropdown<T extends string | number>({ label, icon, value, options, onChange, allLabel, align, iconOnly, compact, fixedLabel }: { fixedLabel?: boolean; iconOnly?: boolean; /** Подпись видна на компьютере, на телефоне — только значок. */ compact?: boolean; label: string; icon?: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void; allLabel?: string; align?: 'right' }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) ref.current?.removeAttribute('open'); };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) {
        e.preventDefault();
        ref.current.removeAttribute('open');
        ref.current.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); };
  }, []);
  const pick = (v: T | null) => {
    onChange(v);
    ref.current?.removeAttribute('open');
    ref.current?.querySelector('summary')?.focus();
  };
  const current = options.find((o) => o.value === value);
  return (
    <details className="trh-drop" ref={ref}>
      <summary className={`chipf${value !== null && allLabel ? ' on' : ''}${iconOnly ? ' ico' : ''}${compact ? ' trh-chip-compact' : ''}${fixedLabel ? ' trh-filter-trigger' : ''}`} aria-label={(iconOnly || compact || fixedLabel) && current ? `${label}: ${current.label}` : label} title={label}>
        {fixedLabel ? <>{label}{icon && <Icon name={icon} />}</> : <>{icon && <Icon name={icon} />}{iconOnly ? null : compact ? <span className="trh-chip-text">{current?.label ?? label}</span> : <>{current?.label ?? label}<Icon name="down" /></>}</>}
      </summary>
      <div className={`trh-drop-menu surf-strong${align === 'right' ? ' right' : ''}`}>
        {allLabel && <button type="button" className={value === null ? 'on' : undefined} onClick={() => pick(null)}>{allLabel}</button>}
        {options.map((o) => (
          <button type="button" key={String(o.value)} className={o.value === value ? 'on' : undefined} aria-pressed={o.value === value} onClick={() => pick(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </details>
  );
}

export const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" className={`chipf${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>{children}</button>
);

const PRICE_HI = 5000; // правая граница ползунка в фильтрах: «5 000 ₽ и дороже»
const PRICE_STEP = 100;

/** Цена «от и до»: два движка на одной шкале. Значение применяется, когда палец отпущен. */
export function PriceRange({ min, max, onChange, limit = PRICE_HI, label = 'Цена' }: { min: number; max: number; onChange: (min: number, max: number) => void; limit?: number; label?: string }) {
  const [lo, setLo] = useState(min);
  const [hi, setHi] = useState(max);
  const commit = () => onChange(lo, hi);
  return (
    <div className="trh-range">
      <div className="trh-range-vals"><span>от <b>{rub(lo)}</b></span><span>{hi >= limit ? <>больше <b>{rub(limit)}</b></> : <>до <b>{rub(hi)}</b></>}</span></div>
      <div className="trh-range-track" style={{ '--a': `${(lo / limit) * 100}%`, '--b': `${(hi / limit) * 100}%` } as CSSProperties}>
        <input type="range" aria-label={`${label} от`} min={0} max={limit} step={PRICE_STEP} value={lo} onChange={(e) => setLo(Math.min(Number(e.target.value), hi - PRICE_STEP))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        <input type="range" aria-label={`${label} до`} min={0} max={limit} step={PRICE_STEP} value={hi} onChange={(e) => setHi(Math.max(Number(e.target.value), lo + PRICE_STEP))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </div>
    </div>
  );
}

type CatalogFilters = {
  subject: string | null;
  priceMin: number | null;
  priceMax: number | null;
  hasIntro: boolean;
};

const emptyFilters: CatalogFilters = { subject: null, priceMin: null, priceMax: null, hasIntro: false };

export function FilterMenu({ value, options, count, onApply }: {
  value: CatalogFilters;
  options: string[];
  count: number;
  onApply: (value: CatalogFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const { priceMin, priceMax } = draft;
  const valid = [priceMin, priceMax].every((price) => price === null || (Number.isSafeInteger(price) && price >= 0 && price <= 1_000_000))
    && (priceMin === null || priceMax === null || priceMin <= priceMax);
  const changePrice = (key: 'priceMin' | 'priceMax', value: string) =>
    setDraft((current) => ({ ...current, [key]: value === '' ? null : Number(value) }));
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const previous = trigger.current;
    const overflowBefore = document.documentElement.style.overflow;
    // Native modal semantics keep focus inside and make the page underneath inert.
    element.showModal();
    document.documentElement.style.overflow = 'hidden';
    return () => {
      element.close();
      document.documentElement.style.overflow = overflowBefore;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);
  const page = open && (
    <dialog ref={dialog} className="trh-fpage" aria-modal="true" aria-label="Фильтры" onCancel={(event) => { event.preventDefault(); setOpen(false); }} onKeyDown={(event) => {
      if (event.key !== 'Tab') return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]')]
        .filter((node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <div className="trh-fpage-head">
        <h2>Фильтры</h2>
        <button type="button" className="trk-iconbtn trk-round" aria-label="Закрыть фильтры" onClick={() => setOpen(false)}><Icon name="x" /></button>
      </div>
      <div className="trh-fpage-body">
        <div className="trh-fpage-group">
          <b>Предмет</b>
          <div className="trh-fpage-opts">
            <button type="button" className={`opt${draft.subject === null ? ' on' : ''}`} aria-pressed={draft.subject === null} onClick={() => setDraft({ ...draft, subject: null })}>Все предметы</button>
            {options.map((o) => (
              <button type="button" key={o} className={`opt${o === draft.subject ? ' on' : ''}`} aria-pressed={o === draft.subject} onClick={() => setDraft({ ...draft, subject: o })}>{o}</button>
            ))}
          </div>
        </div>
        <div className="trh-fpage-group">
          <b>Цена за урок</b>
          <div className="trh-filter-prices">
            <label>От, ₽<input type="number" min={0} max={1_000_000} value={priceMin ?? ''} placeholder="0" onChange={(e) => changePrice('priceMin', e.target.value)} /></label>
            <label>До, ₽<input type="number" min={0} max={1_000_000} value={priceMax ?? ''} placeholder="Без лимита" onChange={(e) => changePrice('priceMax', e.target.value)} /></label>
          </div>
          <div className="trh-range-track" style={{ '--a': `${Math.min(100, (priceMin ?? 0) / PRICE_HI * 100)}%`, '--b': `${Math.min(100, (priceMax ?? PRICE_HI) / PRICE_HI * 100)}%` } as CSSProperties}>
            <input type="range" aria-label="Минимальная цена" min={0} max={PRICE_HI} step={PRICE_STEP} value={Math.min(PRICE_HI, priceMin ?? 0)} onChange={(e) => {
              const price = Math.min(Number(e.target.value), priceMax ?? PRICE_HI);
              setDraft({ ...draft, priceMin: price === 0 ? null : price });
            }} />
            <input type="range" aria-label="Максимальная цена" min={0} max={PRICE_HI} step={PRICE_STEP} value={Math.min(PRICE_HI, priceMax ?? PRICE_HI)} onChange={(e) => {
              const price = Number(e.target.value);
              if (price >= PRICE_HI || price >= (priceMin ?? 0)) setDraft({ ...draft, priceMax: price >= PRICE_HI ? null : price });
            }} />
          </div>
          {!valid && <output className="trk-error">Введите целые суммы от 0 до 1 000 000 ₽. Цена «От» не должна превышать цену «До».</output>}
        </div>
        <div className="trh-fpage-group">
          <b>Формат</b>
          <div className="trh-fpage-opts">
            <button type="button" className={`opt${draft.hasIntro ? ' on' : ''}`} aria-pressed={draft.hasIntro} onClick={() => setDraft({ ...draft, hasIntro: !draft.hasIntro })}>Бесплатное знакомство</button>
          </div>
        </div>
      </div>
      <div className="trh-fpage-foot">
        <button type="button" className="btn btn-line btn-lg" onClick={() => setDraft(emptyFilters)}>Сбросить</button>
        <button type="button" className="btn btn-primary btn-lg" disabled={!valid} onClick={() => { onApply(draft); setOpen(false); }}>Показать</button>
      </div>
    </dialog>
  );
  return (
    <>
      <button ref={trigger} type="button" className="chipf trh-filters trh-filter-trigger" aria-label={count ? `Фильтры: ${count}` : 'Фильтры'} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setDraft(value); setOpen(true); }}>
        Фильтры<Icon name="filter" />{count > 0 && <span className="trh-filter-count" aria-hidden="true">{count}</span>}
      </button>
      {page && createPortal(page, document.querySelector('.tr') ?? document.body)}
    </>
  );
}
