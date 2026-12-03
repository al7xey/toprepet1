import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { TutorFilter } from '../api/types';
import { Icon } from './icon';
import { IconButton, Tabs } from './kit';

/** Выпадающее меню фильтра из белого стекла. */
export function Dropdown<T extends string | number>({ label, icon, value, options, onChange, allLabel, align, iconOnly, compact }: { iconOnly?: boolean; /** Подпись видна на компьютере, на телефоне — только значок. */ compact?: boolean; label: string; icon?: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void; allLabel?: string; align?: 'right' }) {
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
      <summary className={`chipf${value !== null && allLabel ? ' on' : ''}${iconOnly ? ' ico' : ''}${compact ? ' trh-chip-compact' : ''}`} aria-label={(iconOnly || compact) && current ? `${label}: ${current.label}` : label} title={label}>
        {icon && <Icon name={icon} />}{iconOnly ? null : compact ? <span className="trh-chip-text">{current?.label ?? label}</span> : <>{current?.label ?? label}<Icon name="down" /></>}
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
  subjects: string[];
  priceMin: number | null;
  priceMax: number | null;
  hasIntro: boolean;
};

const SECTIONS = [
  { key: 'price', label: 'Цена' },
  { key: 'intro', label: 'Бесплатное знакомство' },
  { key: 'subject', label: 'Предмет' },
] as const;
const PRICE_PRESETS = [
  { label: 'До 1 000 ₽', min: null, max: 1000 },
  { label: '1 000–2 000 ₽', min: 1000, max: 2000 },
  { label: 'От 2 000 ₽', min: 2000, max: null },
] as const;
const SORTS = [
  { value: 'recommended', label: 'Рекомендуемые', tab: 'По умолчанию' },
  { value: 'price_asc', label: 'Сначала дешевле', tab: 'Дешевле' },
  { value: 'price_desc', label: 'Сначала дороже', tab: 'Дороже' },
] as const;
const SORT_TABS = SORTS.map(({ value, tab }) => ({ value, label: tab }));
type FilterSection = typeof SECTIONS[number]['key'];
const POPULAR_SUBJECTS = ['Математика', 'Русский язык', 'Английский язык', 'Информатика'];
type Panel = 'all' | 'sort' | FilterSection;

function sameSubjects(left: string[], right: string[]) {
  return left.length === right.length && left.every((subject) => right.includes(subject));
}

export function FilterMenu({ value, options, sort, onSort, onApply }: {
  value: CatalogFilters;
  options: string[];
  sort: NonNullable<TutorFilter['sort']>;
  onSort: (sort: NonNullable<TutorFilter['sort']>) => void;
  onApply: (value: CatalogFilters) => void;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [draft, setDraft] = useState(value);
  const [draftSort, setDraftSort] = useState(sort);
  const [subjectDraft, setSubjectDraft] = useState<string[] | null>(null);
  const inSubjectList = subjectDraft !== null;
  const filtersActive = value.priceMin !== null || value.priceMax !== null || value.hasIntro || value.subjects.length > 0;
  const section = SECTIONS.find(({ key }) => key === panel);
  const title = inSubjectList ? 'Предмет' : panel === 'sort' ? 'Сортировка' : section?.label ?? 'Фильтры';
  const sortLabel = SORTS.find(({ value }) => value === sort)?.label;
  const valid = validPriceRange(draft.priceMin, draft.priceMax);
  const filtersChanged = draft.priceMin !== value.priceMin || draft.priceMax !== value.priceMax
    || draft.hasIntro !== value.hasIntro || !sameSubjects(draft.subjects, value.subjects);
  const changed = inSubjectList ? !sameSubjects(subjectDraft, draft.subjects) : panel === 'sort' ? draftSort !== sort : filtersChanged;
  const popularSubjects = options.filter((option) => POPULAR_SUBJECTS.includes(option) || draft.subjects.includes(option));
  const selectedSubjects = subjectDraft ?? draft.subjects;
  const setSubjectChecked = (option: string, checked: boolean) => {
    const subjects = checked ? [...selectedSubjects, option] : selectedSubjects.filter((subject) => subject !== option);
    if (inSubjectList) setSubjectDraft(subjects);
    else setDraft((current) => ({ ...current, subjects }));
  };
  const pointerReturn = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelBody = useRef<HTMLDivElement>(null);
  const allSubjectsButton = useRef<HTMLButtonElement>(null);
  const filtersScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (inSubjectList) {
      if (panelBody.current) panelBody.current.scrollTop = 0;
      dialog.current?.querySelector<HTMLButtonElement>('.trh-fpage-back')?.focus({ preventScroll: true });
    } else if (filtersScroll.current !== null && panelBody.current) {
      panelBody.current.scrollTop = filtersScroll.current;
      filtersScroll.current = null;
      allSubjectsButton.current?.focus({ preventScroll: true });
    }
  }, [inSubjectList]);
  const sortApplyTap = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const applyPanel = () => {
    if (subjectDraft !== null) {
      setDraft((current) => ({ ...current, subjects: subjectDraft }));
      setSubjectDraft(null);
      return;
    }
    if (changed) {
      if (panel === 'sort') onSort(draftSort);
      else onApply(draft);
    }
    setPanel(null);
  };
  const dismissPanel = () => {
    if (inSubjectList) setSubjectDraft(null);
    else setPanel(null);
  };
  const swipe = useRef<{ pointerId: number; top: number } | null>(null);
  const endSwipe = () => {
    swipe.current = null;
    dialog.current?.style.removeProperty('translate');
  };
  const openPanel = (next: Panel, event: MouseEvent<HTMLButtonElement>) => {
    trigger.current = event.currentTarget;
    pointerReturn.current = event.detail > 0;
    setDraft(value);
    setDraftSort(sort);
    filtersScroll.current = null;
    setSubjectDraft(null);
    setPanel(next);
  };
  const clearPointerReturn = (event: { currentTarget: HTMLButtonElement }) =>
    event.currentTarget.removeAttribute('data-pointer-return');
  useEffect(() => {
    const element = dialog.current;
    if (!panel || !element) return;
    const previous = trigger.current;
    const overflowBefore = document.documentElement.style.overflow;
    const bodyOverflowBefore = document.body.style.overflow;
    const canvasBefore = document.documentElement.style.backgroundColor;
    const bodyBackgroundBefore = document.body.style.backgroundColor;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const themeBefore = themeColor?.content;
    // Native modal semantics keep focus inside and make the page underneath inert.
    element.toggleAttribute('data-pointer-open', pointerReturn.current);
    element.showModal();
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.backgroundColor = '#fff';
    document.body.style.backgroundColor = '#fff';
    if (themeColor) themeColor.content = '#ffffff';
    return () => {
      swipe.current = null;
      sortApplyTap.current = null;
      element.close();
      document.documentElement.style.overflow = overflowBefore;
      document.body.style.overflow = bodyOverflowBefore;
      document.documentElement.style.backgroundColor = canvasBefore;
      document.body.style.backgroundColor = bodyBackgroundBefore;
      if (themeColor && themeBefore !== undefined) themeColor.content = themeBefore;
      if (previous?.isConnected) {
        previous.toggleAttribute('data-pointer-return', pointerReturn.current);
        previous.focus({ preventScroll: true });
      }
    };
  }, [panel]);
  const page = panel && (
    <dialog ref={dialog} className="trh-fpage" data-panel={panel} aria-modal="true" aria-label={title} onCancel={(event) => { event.preventDefault(); dismissPanel(); }} onKeyDown={(event) => {
      pointerReturn.current = false;
      event.currentTarget.removeAttribute('data-pointer-open');
      if (event.key !== 'Tab') return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]')]
        .filter((node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <div className="trh-fpage-head"
        onPointerDown={(event) => {
          if (panel === 'all' || !matchMedia('(max-width: 760px)').matches || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('button')) return;
          swipe.current = { pointerId: event.pointerId, top: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = swipe.current;
          if (!start || start.pointerId !== event.pointerId || !dialog.current) return;
          dialog.current.style.translate = `0 ${Math.max(0, event.clientY - start.top)}px`;
        }}
        onPointerUp={(event) => {
          const start = swipe.current;
          if (!start || start.pointerId !== event.pointerId) return;
          endSwipe();
          if (event.clientY - start.top >= 64) setPanel(null);
        }}
        onPointerCancel={endSwipe}
        onLostPointerCapture={(event) => { if (event.target === event.currentTarget) endSwipe(); }}
      >
        {inSubjectList && <IconButton icon="back" label="Назад к фильтрам" className="trh-fpage-back" onClick={dismissPanel} />}
        <h2>{title}</h2>
        {!inSubjectList && <button type="button" className="trh-fpage-text-action trh-fpage-cancel" onClick={dismissPanel}>Отменить</button>}
      </div>
      <div className="trh-fpage-body" ref={panelBody}>
        {panel === 'sort' && <Tabs items={SORT_TABS} value={draftSort} onChange={setDraftSort} vertical wide />}
        {!inSubjectList && (panel === 'all' || panel === 'price') && <div className="trh-fpage-group">
          {panel === 'all' && <b>Цена за урок</b>}
          <PriceRange min={draft.priceMin} max={draft.priceMax} onChange={(priceMin, priceMax) => setDraft({ ...draft, priceMin, priceMax })} />
          <div className="trh-fpage-opts">
            {PRICE_PRESETS.map(({ label, min, max }) => {
              const selected = draft.priceMin === min && draft.priceMax === max;
              return <button type="button" key={label} className={`opt${selected ? ' on' : ''}`} aria-pressed={selected} onClick={() => setDraft({ ...draft, priceMin: min, priceMax: max })}>{label}</button>;
            })}
          </div>
          {!valid && <output className="trk-error">Введите целые суммы от 0 до 1 000 000 ₽. Цена «От» не должна превышать цену «До».</output>}
        </div>}
        {!inSubjectList && (panel === 'all' || panel === 'intro') && <div className="trh-fpage-group">
          {panel === 'all' && <b>Формат</b>}
          <div className="trh-fpage-opts">
            <button type="button" className={`opt${draft.hasIntro ? ' on' : ''}`} aria-pressed={draft.hasIntro} onClick={() => setDraft({ ...draft, hasIntro: !draft.hasIntro })}>{panel === 'all' ? 'Бесплатное знакомство' : 'Только с бесплатным знакомством'}</button>
          </div>
        </div>}
        {panel === 'all' && !inSubjectList && <div className="trh-fpage-group">
          <div className="trh-fpage-group-title">
            <b>Предмет</b>
            <button type="button" ref={allSubjectsButton} className="trh-fpage-text-action" onClick={() => {
              filtersScroll.current = panelBody.current?.scrollTop ?? 0;
              setSubjectDraft(draft.subjects);
            }}>Все</button>
          </div>
          <div className="trh-fpage-opts">
            {popularSubjects.map((subject) => {
              const selected = draft.subjects.includes(subject);
              return <button type="button" key={subject} className={selected ? 'opt on' : 'opt'} aria-pressed={selected}
                onClick={() => setSubjectChecked(subject, !selected)}>{subject}</button>;
            })}
          </div>
        </div>}
        {(panel === 'subject' || inSubjectList) && <div className="trh-fpage-group">
          <div className="trh-subject-choices">
            {options.map((option) => (
              <label key={option} className="trh-subject-choice">
                <span>{option}</span>
                <input type="checkbox" checked={selectedSubjects.includes(option)}
                  onChange={(event) => setSubjectChecked(option, event.currentTarget.checked)} />
                <span className="trh-subject-check" aria-hidden="true"><Icon name="check" size={13} /></span>
              </label>
            ))}
          </div>
        </div>}
      </div>
      <div className="trh-fpage-foot">
        <button type="button" className="btn btn-primary btn-lg" disabled={inSubjectList ? !changed : panel !== 'sort' && changed && !valid} onClick={applyPanel}
          onPointerDown={(event) => {
            if (panel !== 'sort' || event.pointerType !== 'touch' || !event.isPrimary) return;
            event.preventDefault();
            sortApplyTap.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
          }}
          onPointerCancel={() => { sortApplyTap.current = null; }}
          onPointerUp={(event) => {
            const tap = sortApplyTap.current;
            sortApplyTap.current = null;
            if (!tap || tap.pointerId !== event.pointerId || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 8) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom) applyPanel();
          }}
        >{inSubjectList || changed ? 'Применить' : 'Закрыть'}</button>
      </div>
    </dialog>
  );
  return (
    <>
      <button type="button" className={`chipf ico trh-filters${filtersActive ? ' on' : ''}`} title="Фильтры" aria-label="Фильтры" data-active={filtersActive || undefined} aria-haspopup="dialog" aria-expanded={panel === 'all'}
        onBlur={clearPointerReturn} onKeyDown={clearPointerReturn} onClick={(event) => openPanel('all', event)}>
        <Icon name="filter" />
      </button>
      <button type="button" className="chipf ico" title="Сортировка" aria-label={`Сортировка: ${sortLabel}`} aria-haspopup="dialog" aria-expanded={panel === 'sort'}
        onBlur={clearPointerReturn} onKeyDown={clearPointerReturn} onClick={(event) => openPanel('sort', event)}>
        <Icon name="sort" />
      </button>
      {SECTIONS.map(({ key, label }) => (
        <button key={key} type="button" className="chipf" aria-haspopup="dialog" aria-expanded={panel === key}
          onBlur={clearPointerReturn} onKeyDown={clearPointerReturn} onClick={(event) => openPanel(key, event)}>
          {label}
        </button>
      ))}
      {page && createPortal(page, document.querySelector('.tr') ?? document.body)}
    </>
  );
}
