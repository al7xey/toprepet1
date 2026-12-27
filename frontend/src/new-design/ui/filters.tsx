import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useQuery } from '../api/hooks';
import type { TutorFilter } from '../api/types';
import { Icon } from './icon';
import { Button, IconButton, Tabs } from './kit';
import { useChoiceLens } from './choice-lens';
import { useLensDrag } from './lens-drag';

/** Закрываем раскрытый список по внешнему нажатию или Escape с возвратом фокуса. */
export function useDropdownRef(enabled = true) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled]);
  return ref;
}

/** Выпадающий фильтр с общей оптической линзой и отдельной отметкой выбора. */
export function Dropdown<T extends string | number>({ label, placeholder = label, icon, value, options, onChange, allLabel, align, iconOnly, compact }: { iconOnly?: boolean; /** Подпись видна на компьютере, на телефоне — только значок. */ compact?: boolean; label: string; placeholder?: string; icon?: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void; allLabel?: string; align?: 'right' }) {
  const ref = useDropdownRef();
  const [open, setOpen] = useState(false);
  const lens = useChoiceLens(value, open, 'adaptive');
  const drag = useLensDrag({
    selector: 'button[data-choice]', active: '[aria-pressed="true"]', vertical: true,
    onSelect: (option) => option.click(),
  });
  const pick = (v: T | null) => {
    onChange(v);
    ref.current?.removeAttribute('open');
    ref.current?.querySelector('summary')?.focus();
  };
  const current = options.find((o) => o.value === value);
  return (
    <details className="trh-drop" ref={ref} onToggle={(event) => {
      setOpen(event.currentTarget.open);
      if (!event.currentTarget.open) lens.host.onPointerLeave();
    }}>
      <summary className={`chipf${value !== null && allLabel ? ' on' : ''}${iconOnly ? ' ico' : ''}${compact ? ' trh-chip-compact' : ''}`} aria-label={(iconOnly || compact) && current ? `${label}: ${current.label}` : label} title={label}>
        {icon && <Icon name={icon} />}{iconOnly ? null : compact ? <span className="trh-chip-text">{current?.label ?? placeholder}</span> : <>{current?.label ?? placeholder}<Icon name="down" /></>}
      </summary>
      <div className={`trh-drop-menu trh-drop-optic surf-strong${align === 'right' ? ' right' : ''}`}
        {...lens.host} {...drag.handlers} style={drag.style ?? lens.host.style} data-dragging={drag.dragging || undefined}
        onPointerLeave={() => { lens.host.onPointerLeave(); drag.handlers.onPointerLeave(); }}
        onClickCapture={(event) => { lens.host.onClickCapture(event); drag.handlers.onClickCapture(event); }}>
        {lens.indicator}
        {allLabel && <button type="button" data-choice="all" aria-pressed={value === null} onClick={() => pick(null)}>{allLabel}{value === null && <Icon name="check" />}</button>}
        {options.map((o, index) => (
          <button type="button" key={String(o.value)} data-choice={index} aria-pressed={o.value === value} onClick={() => pick(o.value)}>
            {o.label}{o.value === value && <Icon name="check" />}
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

type PriceBounds = { min: number; max: number };

export function PriceRange({ min, max, onChange, limit = PRICE_HI, ceiling = 1_000_000, label = 'Цена', bounds, openUpperEnd = false, errorId, errorMessage }: {
  min: number | null;
  max: number | null;
  onChange: (min: number | null, max: number | null) => void;
  limit?: number;
  ceiling?: number;
  label?: string;
  bounds?: PriceBounds | null;
  openUpperEnd?: boolean;
  errorId?: string;
  errorMessage?: string;
}) {
  const compact = bounds !== undefined;
  const [editing, setEditing] = useState<'min' | 'max' | null>(null);
  const floor = bounds?.min ?? 0;
  const top = bounds?.max ?? limit;
  const lower = Math.max(floor, Math.min(min ?? floor, top));
  const upper = Math.max(floor, Math.min(max ?? top, top));
  const span = top - floor;
  const inputs = [
    { key: 'min', prefix: 'От', value: min, fallback: bounds?.min, placeholder: compact ? '' : '0' },
    { key: 'max', prefix: 'До', value: max, fallback: bounds?.max, placeholder: openUpperEnd || !compact ? 'Без лимита' : '' },
  ] as const;
  return (
    <div className={compact ? 'trh-range trh-range-compact' : 'trh-range'}>
      <div className="trh-filter-prices">
        {inputs.map(({ key, prefix, value, fallback, placeholder }) => (
          <label key={key}>
            {!(openUpperEnd && key === 'max' && value === null) && <span>{prefix}{compact ? '' : ', ₽'}</span>}
            <input type="number" inputMode="numeric" aria-label={`${prefix}, ₽`} aria-invalid={errorId ? true : undefined} aria-describedby={errorId} min={compact ? 0 : floor} max={ceiling}
              value={value ?? (editing !== key && !(openUpperEnd && key === 'max') ? fallback : undefined) ?? ''}
              placeholder={openUpperEnd && key === 'max' ? placeholder : fallback !== undefined ? String(fallback) : placeholder}
              onFocus={() => setEditing(key)} onBlur={() => setEditing(null)}
              onChange={(event) => {
                const entered = event.target.value === '' ? null : Number(event.target.value);
                // A typed ceiling is precise; only the slider's right edge removes it.
                const next = entered === fallback && !(openUpperEnd && key === 'max') ? null : entered;
                if (key === 'min') onChange(next, max);
                else onChange(min, next);
              }}
            />
          </label>
        ))}
      </div>
      {errorMessage && <p id={errorId} className="trk-error" aria-live="polite">{errorMessage}</p>}
      {(bounds || !compact) && <div className="trh-range-track" data-invalid={compact && Boolean(errorMessage) || undefined} style={{ '--a': `${span ? (Math.min(lower, upper) - floor) / span * 100 : 0}%`, '--b': `${span ? (Math.max(lower, upper) - floor) / span * 100 : 100}%` } as CSSProperties}>
        <input type="range" aria-label={`${label} от`} min={floor} max={top} step={compact ? 1 : PRICE_STEP} value={lower} disabled={!span || (compact && Boolean(errorMessage))} onChange={(event) => {
          const price = Math.min(Number(event.target.value), upper);
          onChange(price === floor ? null : price, max);
        }} />
        <input type="range" aria-label={`${label} до`} aria-valuetext={openUpperEnd && max == null ? 'Без лимита' : undefined} min={floor} max={top} step={compact ? 1 : PRICE_STEP} value={upper} disabled={!span || (compact && Boolean(errorMessage))} onChange={(event) => {
          const price = Number(event.target.value);
          if (price >= lower) onChange(min, price === top ? null : price);
        }} />
      </div>}
    </div>
  );
}

async function catalogPriceBounds(): Promise<PriceBounds | null> {
  const [ascending, descending] = await Promise.all([
    api.listTutors({ limit: 1, sort: 'price_asc' }),
    api.listTutors({ limit: 1, sort: 'price_desc' }),
  ]);
  const min = ascending.items[0]?.studentPrice;
  const max = descending.items[0]?.studentPrice;
  if (min === undefined || max === undefined || min > max) return null;
  if (min < max) return { min, max };
  // Every tutor has the same price: widen the range so the slider still moves.
  const floor = Math.floor(min / 500) * 500;
  return { min: floor, max: floor + 2000 };
}

type CatalogFilters = Pick<TutorFilter,'durationMin'|'lessonFormat'|'lessonBudgetMax'> & {
  subjects: string[];
  priceMin: number | null;
  priceMax: number | null;
  readyNow?: boolean;
  hasIntro: boolean;
};

const SECTIONS = [
  { key: 'price', label: 'Цена' },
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
const LESSON_FORMATS = [{ value: '', label: 'Любой' }, { value: 'online', label: 'Онлайн' }, { value: 'in_person', label: 'Очно' }] as const;
type FilterSection = typeof SECTIONS[number]['key'];
// Mandatory subjects first, then the federal ranking of elective ЕГЭ subjects (2026).
// https://t.me/s/rosobrnadzor_official/2644
const EXAM_SUBJECTS = [
  'Математика', 'Русский язык', 'Обществознание', 'Информатика', 'Физика', 'Биология',
  'Химия', 'История', 'Английский язык', 'Литература', 'География',
];
const SUBJECT_PREVIEW_COUNT = 9;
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
  const priceErrorId = useId();
  const resetDescriptionId = useId();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [draft, setDraft] = useState(value);
  const [draftSort, setDraftSort] = useState(sort);
  const [subjectDraft, setSubjectDraft] = useState<string[] | null>(null);
  const [loadPrices, setLoadPrices] = useState(false);
  const prices = useQuery(loadPrices ? 'catalog-price-bounds' : null, catalogPriceBounds);
  const bounds = prices.data ?? null;
  const inSubjectList = subjectDraft !== null;
  const filtersActive = value.durationMin || value.lessonFormat || value.lessonBudgetMax != null || value.readyNow || value.priceMin !== null || value.priceMax !== null || value.hasIntro || value.subjects.length > 0;
  const section = SECTIONS.find(({ key }) => key === panel);
  const title = inSubjectList ? 'Предмет' : panel === 'sort' ? 'Сортировка' : section?.label ?? 'Фильтры';
  const sortLabel = SORTS.find(({ value }) => value === sort)?.label;
  const priceChanged = draft.priceMin !== value.priceMin || draft.priceMax !== value.priceMax;
  const minimum = 0;
  const maximum = 1_000_000;
  const priceError = !priceChanged ? undefined
    : ![draft.priceMin, draft.priceMax].every((price) => price === null || validPriceRange(price, null, maximum) && price >= minimum)
      ? `Укажите целые суммы от ${minimum.toLocaleString('ru-RU')} до ${maximum.toLocaleString('ru-RU')} ₽.`
      : !validPriceRange(draft.priceMin, draft.priceMax, maximum)
        ? 'Цена «От» не должна превышать цену «До».'
        : undefined;
  const outsideInventory = !priceError && bounds && ((draft.priceMax != null && draft.priceMax < bounds.min) || (draft.priceMin != null && draft.priceMin > bounds.max));
  const filtersChanged = draft.durationMin!==value.durationMin || draft.lessonFormat!==value.lessonFormat || draft.lessonBudgetMax!==value.lessonBudgetMax || draft.readyNow !== value.readyNow || priceChanged || draft.hasIntro !== value.hasIntro || !sameSubjects(draft.subjects, value.subjects);
  const changed = inSubjectList ? !sameSubjects(subjectDraft, draft.subjects) : panel === 'sort' ? draftSort !== sort : filtersChanged;
  const orderedSubjects = [...new Set([...EXAM_SUBJECTS, ...options])].filter((subject) => options.includes(subject));
  const shownSubjects = orderedSubjects.filter((subject, index) => index < SUBJECT_PREVIEW_COUNT || draft.subjects.includes(subject));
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
  const sortApplyButton = useRef<HTMLButtonElement>(null);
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
  const applyPanelRef = useRef(applyPanel);
  useLayoutEffect(() => { applyPanelRef.current = applyPanel; });
  useLayoutEffect(() => {
    const button = sortApplyButton.current;
    if (panel !== 'sort' || !button) return;
    let start: Touch | null = null;
    const touchStart = (event: TouchEvent) => { start = event.touches.length === 1 ? event.changedTouches.item(0) : null; };
    const touchMoved = (point: Touch) => !start || Math.hypot(point.clientX - start.clientX, point.clientY - start.clientY) > 8;
    const touchMove = (event: TouchEvent) => {
      const touch = Array.from(event.changedTouches).find((point) => point.identifier === start?.identifier);
      if (event.touches.length !== 1 || (touch && touchMoved(touch))) start = null;
    };
    const touchEnd = (event: TouchEvent) => {
      const touch = Array.from(event.changedTouches).find((point) => point.identifier === start?.identifier);
      const bounds = button.getBoundingClientRect();
      const tap = touch && !touchMoved(touch) && touch.clientX >= bounds.left && touch.clientX <= bounds.right && touch.clientY >= bounds.top && touch.clientY <= bounds.bottom;
      start = null;
      if (!tap || !event.cancelable || event.touches.length) return;
      // Chromium may omit click on the first tap after dragging a sort option.
      // Cancel the actual touchend before closing so a compatibility click cannot open a tutor underneath.
      event.preventDefault();
      applyPanelRef.current();
    };
    const touchCancel = () => { start = null; };
    button.addEventListener('touchstart', touchStart, { passive: true });
    button.addEventListener('touchmove', touchMove, { passive: true });
    button.addEventListener('touchend', touchEnd, { passive: false });
    button.addEventListener('touchcancel', touchCancel, { passive: true });
    return () => {
      button.removeEventListener('touchstart', touchStart);
      button.removeEventListener('touchmove', touchMove);
      button.removeEventListener('touchend', touchEnd);
      button.removeEventListener('touchcancel', touchCancel);
    };
  }, [panel]);
  const dismissPanel = () => {
    if (inSubjectList) setSubjectDraft(null);
    else setPanel(null);
  };
  // The explicit cross resets only the active filter scope. Escape, the
  // backdrop, a swipe and the nested back arrow discard the draft instead.
  const resetAndClose = () => {
    if (inSubjectList || panel === 'subject') onApply({...value, subjects: []});
    else if (panel === 'price') onApply({...value, priceMin: null, priceMax: null});
    else if (panel === 'sort') onSort('recommended');
    else onApply({subjects: [], priceMin: null, priceMax: null, hasIntro: false, readyNow: false,
      durationMin: undefined, lessonFormat: undefined, lessonBudgetMax: undefined});
    setSubjectDraft(null);
    setPanel(null);
  };
  const backdropDown = useRef(false);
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
    if (next === 'all' || next === 'price') setLoadPrices(true);
    filtersScroll.current = null;
    setSubjectDraft(null);
    setPanel(next);
  };
  const clearPointerReturn = (event: { currentTarget: HTMLButtonElement }) =>
    event.currentTarget.removeAttribute('data-pointer-return');
  useLayoutEffect(() => {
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
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.backgroundColor = '#fff';
    document.body.style.backgroundColor = '#fff';
    if (themeColor) themeColor.content = '#ffffff';
    element.showModal();
    return () => {
      swipe.current = null;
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
  // Backdrop is not an extra action inside the dialog. Native listeners
  // distinguish its pointer click from an explicit reset or a nested back.
  useEffect(() => {
    const element = dialog.current;
    if (!panel || !element) return;
    backdropDown.current = false;
    const onDown=(event:PointerEvent)=>{
      const r=element.getBoundingClientRect();
      backdropDown.current=event.target===element && (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom);
    };
    const onClick=(event:globalThis.MouseEvent)=>{
      if (!backdropDown.current || event.target!==element) return;
      backdropDown.current=false;
      if(inSubjectList)setSubjectDraft(null);
      else setPanel(null);
    };
    const onCancel=()=>{backdropDown.current=false;};
    element.addEventListener('pointerdown',onDown);
    element.addEventListener('click',onClick);
    element.addEventListener('pointercancel',onCancel);
    return ()=>{
      element.removeEventListener('pointerdown',onDown);
      element.removeEventListener('click',onClick);
      element.removeEventListener('pointercancel',onCancel);
    };
  },[panel,inSubjectList]);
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
          if (panel === 'all' || !matchMedia('(max-width: 760px) and (prefers-reduced-motion: no-preference)').matches || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('button')) return;
          swipe.current = { pointerId: event.pointerId, top: event.clientY };
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* указатель уже отпущен */ }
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
        <h2>{title}{inSubjectList && <output className="trh-subject-count" aria-label="Выбрано предметов">{selectedSubjects.length}</output>}</h2>
        <button type="button" className="trk-iconbtn trk-round trh-fpage-cancel" aria-label="Закрыть фильтры" aria-describedby={resetDescriptionId} title="Сбросить и закрыть" onClick={resetAndClose}><Icon name="x" /></button>
        <span className="trk-sr" id={resetDescriptionId}>Сбросить текущий фильтр и закрыть</span>
      </div>
      <div className="trh-fpage-body" ref={panelBody}>
        {panel === 'sort' && <Tabs items={SORT_TABS} value={draftSort} onChange={setDraftSort} vertical wide />}
        {!inSubjectList && (panel === 'all' || panel === 'price') && <div className="trh-fpage-group">
          <b>Цена за 60 минут</b>
          <PriceRange min={draft.priceMin} max={draft.priceMax} bounds={bounds} errorId={priceError ? priceErrorId : undefined} errorMessage={priceError}
            onChange={(priceMin, priceMax) => setDraft((current) => ({ ...current, priceMin, priceMax }))} />
          {outsideInventory && <output className="trh-price-status">Пока нет анкет с такой ценой. Можно проверить каталог с этим условием.</output>}
          {prices.loading && <output className="trh-price-status">Загружаем цены…</output>}
          {prices.error && <div className="trh-price-status trh-price-error"><span>Не удалось загрузить диапазон.</span><Button variant="line" size="s" onClick={prices.reload}>Повторить</Button></div>}
          <div className="trh-fpage-opts">
            {PRICE_PRESETS.map(({ label, min, max }) => {
              if (bounds && ((max !== null && max < bounds.min) || (min !== null && min > bounds.max))) return null;
              const priceMin = bounds && min !== null && min <= bounds.min ? null : min;
              const priceMax = bounds && max !== null && max >= bounds.max ? null : max;
              if (priceMin === null && priceMax === null) return null;
              const selected = draft.priceMin === priceMin && draft.priceMax === priceMax;
              return <button type="button" key={label} className={selected ? 'opt on' : 'opt'} aria-pressed={selected}
                onClick={() => setDraft((current) => ({
                  ...current, priceMin: selected ? null : priceMin, priceMax: selected ? null : priceMax,
                }))}>{label}</button>;
            })}
          </div>
        </div>}
        {(panel === 'all' || panel === 'subject') && !inSubjectList && <div className="trh-fpage-group">
          <div className="trh-fpage-group-title">
            <b>{panel === 'all' ? 'Предмет' : 'Популярные предметы'}</b>
            <Button buttonRef={allSubjectsButton} className="trh-all-subjects" variant="line" size="s" onClick={() => {
              filtersScroll.current = panelBody.current?.scrollTop ?? 0;
              setSubjectDraft(draft.subjects);
            }}>Все предметы</Button>
          </div>
          <p className="sm muted">{draft.subjects.length ? `Выбрано: ${draft.subjects.length}. Достаточно совпадения с одним предметом.` : "Достаточно совпадения с одним предметом."}</p>
          <div className="trh-fpage-opts trh-subject-preview">
            {shownSubjects.map((subject) => {
              const selected = draft.subjects.includes(subject);
              return <button type="button" className={selected ? 'opt on' : 'opt'} key={subject} aria-pressed={selected}
                onClick={() => setSubjectChecked(subject, !selected)}>{subject}</button>;
            })}
          </div>
        </div>}
        {panel === 'all' && !inSubjectList && (draft.durationMin || draft.lessonBudgetMax != null) && <div className="trh-fpage-group trh-origin-filters">
          <b>Условия поиска по уроку</b>
          <div className="trh-fpage-opts">
            {draft.durationMin && <button type="button" className="opt on" onClick={() => setDraft(current => ({...current,durationMin:undefined,lessonBudgetMax:undefined}))} aria-label="Убрать длительность урока">{draft.durationMin} мин <Icon name="x" size={14}/></button>}
            {draft.lessonBudgetMax != null && <button type="button" className="opt on" onClick={() => setDraft(current => ({...current,lessonBudgetMax:undefined}))} aria-label="Убрать бюджет урока">До {draft.lessonBudgetMax.toLocaleString('ru-RU')} ₽ <Icon name="x" size={14}/></button>}
          </div>
        </div>}
        {panel === 'all' && !inSubjectList && <div className="trh-fpage-group">
          <fieldset className="trh-format-picker">
            <legend>Формат занятий</legend>
            <Tabs items={[...LESSON_FORMATS]} value={draft.lessonFormat ?? ''} wide onChange={(format) => setDraft((current) => ({ ...current, lessonFormat: format || undefined }))} />
          </fieldset>
          <b>Дополнительно</b>
          <div className="trh-fpage-opts">
            <button type="button" className={draft.readyNow ? "opt on" : "opt"} aria-pressed={Boolean(draft.readyNow)} onClick={() => setDraft(current => ({ ...current, readyNow: !current.readyNow }))}>Готовы помочь сейчас</button>
            <button type="button" className={draft.hasIntro ? 'opt on' : 'opt'} aria-pressed={draft.hasIntro}
              onClick={() => setDraft((current) => ({ ...current, hasIntro: !current.hasIntro }))}>Бесплатное знакомство</button>
          </div>
        </div>}
        {inSubjectList && <div className="trh-fpage-group">
          <p className="sm muted">Можно выбрать несколько. Покажем тех, кто ведёт хотя бы один из этих предметов.</p>
          <div className="trh-subject-choices">
            {orderedSubjects.map((option) => (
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
        <Button buttonRef={sortApplyButton} size="lg" disabled={!inSubjectList && panel !== 'sort' && changed && Boolean(priceError)}
          onClick={applyPanel}>Применить</Button>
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
        <button key={key} type="button" className={(key === 'price' ? value.priceMin !== null || value.priceMax !== null : value.subjects.length > 0) ? 'chipf on' : 'chipf'} aria-haspopup="dialog" aria-expanded={panel === key}
          onBlur={clearPointerReturn} onKeyDown={clearPointerReturn} onClick={(event) => openPanel(key, event)}>
          {label}
        </button>
      ))}
      <button type="button" className={`chipf trh-intro-chip${value.hasIntro ? ' on' : ''}`} aria-pressed={value.hasIntro}
        onClick={() => onApply({ ...value, hasIntro: !value.hasIntro })}>Бесплатное знакомство</button>
      {page && createPortal(page, document.querySelector('.tr') ?? document.body)}
    </>
  );
}
