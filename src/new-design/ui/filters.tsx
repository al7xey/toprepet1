import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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

export function validPriceRange(min: number | null, max: number | null, limit = 1_000_000) {
  return [min, max].every((price) => price === null || (Number.isSafeInteger(price) && price >= 0 && price <= limit))
    && (min === null || max === null || min <= max);
}

export function PriceRange({ min, max, onChange, limit = PRICE_HI, ceiling = 1_000_000, label = 'Цена' }: {
  min: number | null;
  max: number | null;
  onChange: (min: number | null, max: number | null) => void;
  limit?: number;
  ceiling?: number;
  label?: string;
}) {
  const lower = Math.max(0, Math.min(min ?? 0, limit));
  const upper = Math.max(0, Math.min(max ?? limit, limit));
  return (
    <div className="trh-range">
      <div className="trh-filter-prices">
        <label>От, ₽<input type="number" min={0} max={ceiling} value={min ?? ''} placeholder="0" onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value), max)} /></label>
        <label>До, ₽<input type="number" min={0} max={ceiling} value={max ?? ''} placeholder="Без лимита" onChange={(e) => onChange(min, e.target.value === '' ? null : Number(e.target.value))} /></label>
      </div>
      <div className="trh-range-track" style={{ '--a': `${lower / limit * 100}%`, '--b': `${upper / limit * 100}%` } as CSSProperties}>
        <input type="range" aria-label={`${label} от`} min={0} max={limit} step={PRICE_STEP} value={lower} onChange={(e) => {
          const price = Math.min(Number(e.target.value), Math.max(0, max ?? limit));
          onChange(price === 0 ? null : price, max);
        }} />
        <input type="range" aria-label={`${label} до`} min={0} max={limit} step={PRICE_STEP} value={upper} onChange={(e) => {
          const price = Number(e.target.value);
          if (price >= limit || price >= (min ?? 0)) onChange(min, price === limit ? null : price);
        }} />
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
  const valid = validPriceRange(draft.priceMin, draft.priceMax);
  const canReset = Boolean(draft.subject || draft.hasIntro || draft.priceMin !== null || draft.priceMax !== null);
  const pointerReturn = useRef(false);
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
      if (previous?.isConnected) {
        previous.toggleAttribute('data-pointer-return', pointerReturn.current);
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);
  const page = open && (
    <dialog ref={dialog} className="trh-fpage" aria-modal="true" aria-label="Фильтры" onCancel={(event) => { event.preventDefault(); setOpen(false); }} onKeyDown={(event) => {
      pointerReturn.current = false;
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
          <PriceRange min={draft.priceMin} max={draft.priceMax} onChange={(priceMin, priceMax) => setDraft({ ...draft, priceMin, priceMax })} />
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
        {canReset && <button type="button" className="btn btn-line btn-lg" onClick={() => {
          dialog.current?.querySelector<HTMLButtonElement>('.trh-fpage-head button')?.focus();
          setDraft(emptyFilters);
        }}>Сбросить</button>}
        <button type="button" className="btn btn-primary btn-lg" disabled={!valid} onClick={() => { onApply(draft); setOpen(false); }}>Показать</button>
      </div>
    </dialog>
  );
  return (
    <>
      <button ref={trigger} type="button" className="chipf trh-filters trh-filter-trigger" aria-label={count ? `Фильтры: ${count}` : 'Фильтры'} aria-haspopup="dialog" aria-expanded={open}
        onBlur={(event) => event.currentTarget.removeAttribute('data-pointer-return')}
        onKeyDown={(event) => event.currentTarget.removeAttribute('data-pointer-return')}
        onClick={(event) => { pointerReturn.current = event.detail > 0; setDraft(value); setOpen(true); }}>
        Фильтры<Icon name="filter" />{count > 0 && <span className="trh-filter-count" aria-hidden="true">{count}</span>}
      </button>
      {page && createPortal(page, document.querySelector('.tr') ?? document.body)}
    </>
  );
}
