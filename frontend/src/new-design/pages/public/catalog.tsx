import { useLiquidLens } from '../../ui/liquid-lens';
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type FocusEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { subjects } from '../../../entities/lesson';
import { ApiError, api, staticTutors, type TutorFilter } from '../../api';
import { safeChoice, trackGoal } from '../../../features/analytics';
import { PublicLayout } from '../../layout/layouts';
import { getCatalogReturn, markCatalogReturn } from '../../lib/catalog-return';
import { readCatalogFilter, writeCatalogFilter } from '../../lib/catalog-filter';
import { useSession } from '../../api/session';
import { CatalogMetadata } from '../../seo/catalog-metadata';
import { CATALOG_PAGE_SIZE as PAGE, listReducer, type ListState } from '../../lib/catalog-list';
import { count, rub } from '../../lib/format';
import { suggestSubject } from '../../lib/did-you-mean';
import { Button, EmptyState, ErrorState, FilterMenu, PageHeader, SearchField, TutorGrid } from '../../ui';

import { RemovableChoice } from '../../ui/removable-choice';
import './catalog.css';

// Браузер может считать частично видимый фильтр или поле под шапкой уже открытыми.
function revealCatalogControl({ target }: FocusEvent<HTMLElement>) {
  if (!target.matches(':focus-visible') || target.closest('dialog')) return;
  requestAnimationFrame(() => {
    if (document.activeElement === target) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  });
}

import {useListingImpressions} from '../../lib/listing-observation';

const SUBJECTS = subjects.filter((s) => s !== 'Другой предмет');
export default function CatalogPage() {
  const filtersLens = useLiquidLens<HTMLElement>('button.chipf');
  const { user } = useSession();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  const filter = useMemo(() => readCatalogFilter(new URLSearchParams(search), SUBJECTS), [search]);
  const setFilter = (next: TutorFilter, replace = true) => setParams(writeCatalogFilter(params, next), { replace });
  // Only an explicit keyboard action that removes its own button should move
  // focus. Pointer use and history navigation must not open the soft keyboard.
  const tools = useRef<HTMLElement>(null);
  const searchBar = useRef<HTMLElement>(null);
  const nextFocus = useRef<number | 'search' | null>(null);
  const recover = (target: number | 'search', action: () => void) => {
    if (document.activeElement?.matches('button:focus-visible')) nextFocus.current = target;
    action();
  };
  useEffect(() => {
    const target = nextFocus.current;
    nextFocus.current = null;
    if (target === null || document.activeElement !== document.body) return;
    if (target === 'search') {
      searchBar.current?.querySelector('input')?.focus();
      return;
    }
    const chips = tools.current?.querySelectorAll<HTMLButtonElement>('.trh-applied-x');
    const control = chips?.[target] ?? chips?.[target - 1] ?? tools.current?.querySelector<HTMLButtonElement>('.trh-filters');
    control?.focus();
  }, [search]);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(filter) + attempt;
  const [restored] = useState(() => {
    const saved = getCatalogReturn(location);
    return saved ? { saved, locationKey: location.key, key } : undefined;
  });
  const [list, dispatch] = useReducer(listReducer, undefined, (): ListState => restored?.saved.list
    ? { ...restored.saved.list, key, more: false }
    : { key: '', items: staticTutors().slice(0, PAGE), total: null, cursor: null, more: false, error: null });
  const sentinel = useRef<HTMLDivElement>(null);
  const catalogKey = location.key;
  const [restorePainted, setRestorePainted] = useState(!restored);
  const fresh = list.key === key;
  const { items, total, cursor } = list;
  const loading = !fresh || list.more;
  const error = fresh ? list.error : null;
  // The build snapshot is valid only for the unfiltered catalogue. Never let a
  // quick click on stale results open an unrelated tutor while filters load.
  const initialUnfiltered = items.length > 0 && list.key === '' && !filter.durationMin && !filter.lessonFormat && filter.lessonBudgetMax == null && !filter.query && !filter.subject && !filter.subjects?.length && filter.priceMin == null && filter.priceMax == null && !filter.readyNow && !filter.hasIntro && filter.sort === 'recommended';
  const resultsRef=useRef<HTMLElement>(null);
  useListingImpressions(resultsRef, fresh && !error ? items : undefined);
  const visibleItems = fresh || initialUnfiltered ? items : [];

  const returning = restored?.locationKey === catalogKey && restored.key === key;
  const restoring = returning && !restorePainted;
  const loadToAnchor = restoring && fresh && !error && cursor && items.length < restored.saved.count;

  // Let the mounted results and fonts settle before restoring scroll and keyboard focus.
  useEffect(() => {
    if (!restoring || !fresh || loadToAnchor) return;
    let disposed = false;
    let frame = 0;
    void document.fonts.ready.then(() => {
      if (disposed) return;
      frame = requestAnimationFrame(() => {
        const card = [...document.querySelectorAll<HTMLAnchorElement>('main a[data-tutor-id]')].find((item) => item.dataset.tutorId === restored.saved.tutorId);
        if (card && document.activeElement === document.body) {
          card.focus({ preventScroll: true });
          window.scrollTo({ top: restored.saved.scrollY, behavior: 'instant' });
          const bounds = card.getBoundingClientRect();
          if (bounds.bottom <= 0 || bounds.top >= window.innerHeight)
            card.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
        setRestorePainted(true);
      });
    });
    return () => { disposed = true; cancelAnimationFrame(frame); };
  }, [restored, restoring, fresh, loadToAnchor]);

  // первая страница при смене фильтров
  // Back can revisit this history entry after a second search replaced the list.
  const reuseInitial = returning && fresh && Boolean(restored.saved.list);
  // Respect the API limit when reloading a long catalogue after a full refresh.
  const limit = returning ? Math.min(50, Math.max(PAGE, restored.saved.count)) : PAGE;
  useEffect(() => {
    if (reuseInitial) return;
    let alive = true;
    const k = key;
    api.listTutors({ ...filter, limit }).then(
      (page) => { if (alive) dispatch({ type: 'first', key: k, items: page.items, total: page.total, cursor: page.nextCursor }); },
      (e: unknown) => { if (alive) dispatch({ type: 'fail', key: k, message: e instanceof ApiError ? e.message : 'Не удалось загрузить каталог. Проверьте соединение и попробуйте ещё раз.' }); },
    );
    return () => { alive = false; };
  }, [filter, key, reuseInitial, limit]);

  // следующие страницы — автоматически при прокрутке
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !cursor || !fresh || error || (restoring && !loadToAnchor)) return;
    let alive = true;
    const loadMore = () => {
      dispatch({ type: 'more-start' });
      api.listTutors({ ...filter, limit: PAGE, cursor }).then(
        (page) => { if (alive) dispatch({ type: 'more', items: page.items, cursor: page.nextCursor }); },
        () => { if (alive) dispatch({ type: 'more-fail', message: 'Не удалось загрузить ещё анкеты.' }); },
      );
    };
    if (loadToAnchor) {
      loadMore();
      return () => { alive = false; };
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      loadMore();
    }, { rootMargin: '1600px 0px' });
    io.observe(node);
    return () => { alive = false; io.disconnect(); };
  }, [cursor, fresh, filter, error, restoring, loadToAnchor]);

  const set = (patch: Partial<TutorFilter>) => setFilter({ ...filter, ...patch, cursor: null });
  const filterCount = Number(Boolean(filter.durationMin)) + Number(Boolean(filter.lessonFormat)) + Number(filter.lessonBudgetMax!=null) + Number(Boolean(filter.readyNow)) + Number(Boolean(filter.subject || filter.subjects?.length)) + Number(filter.priceMin != null || filter.priceMax != null) + Number(Boolean(filter.hasIntro));
  const suggestion = !loading && total === 0 && filter.query ? suggestSubject(filter.query, SUBJECTS) : null;
  const emptyResetVariant = suggestion ? 'line' : 'primary';
  const clearFilters = () => recover(0, () => setFilter({ sort: filter.sort, query: filter.query }));

  const sortDescription = filter.sort === 'price_asc' ? 'Сначала дешевле' : filter.sort === 'price_desc' ? 'Сначала дороже' : '';
  const emptyHint = filterCount > 0
    ? 'Уберите одно из условий или сбросьте фильтры.'
    : filter.query ? 'Попробуйте другое имя, предмет или тему.' : 'В каталоге пока нет опубликованных анкет.';
  const selectedSubjects = filter.subjects ?? (filter.subject ? [filter.subject] : []);
  const appliedFilters = [
    ...(filter.durationMin ? [{label:filter.durationMin+' мин',remove:()=>set({durationMin:undefined,lessonBudgetMax:undefined})}]:[]),
    ...(filter.lessonFormat ? [{label:filter.lessonFormat==='online'?'Онлайн':'Очно',remove:()=>set({lessonFormat:undefined})}]:[]),
    ...(filter.lessonBudgetMax!=null ? [{label:'До '+rub(filter.lessonBudgetMax)+(filter.durationMin?' за '+filter.durationMin+' мин':' за урок'),remove:()=>set({lessonBudgetMax:undefined})}]:[]),
    ...selectedSubjects.map((subject) => ({
      label: subject,
      remove: () => set({ subject: undefined, subjects: selectedSubjects.filter((value) => value !== subject) }),
    })),
    ...(filter.priceMin != null || filter.priceMax != null ? [{
      label: filter.priceMin != null && filter.priceMax != null
        ? `За час: ${rub(filter.priceMin)}–${rub(filter.priceMax)}`
        : filter.priceMin != null ? `За час: от ${rub(filter.priceMin)}` : `За час: до ${rub(filter.priceMax!)}`,
      remove: () => set({ priceMin: undefined, priceMax: undefined }),
    }] : []),
    ...(filter.readyNow ? [{ label: 'Готовы помочь сейчас', remove: () => set({ readyNow: undefined }) }] : []),
    ...(filter.hasIntro ? [{ label: 'Бесплатное знакомство', remove: () => set({ hasIntro: undefined }) }] : []),
  ];

  return (
    <PublicLayout tight>
      <CatalogMetadata tutors={visibleItems} />
      <PageHeader title="Репетиторы" />

      <search ref={searchBar} className="trh-catalog-search" onFocusCapture={revealCatalogControl}>
        <CatalogSearch query={filter.query ?? ''} onSearch={(query) => {
          if (!query && searchBar.current?.querySelector('.trk-search-clear:focus-visible')) {
            searchBar.current.querySelector('input')?.focus();
          }
          if (query !== (filter.query ?? '')) setFilter({ ...filter, query: query || undefined }, false);
          trackGoal('teacher_search', { has_query: Boolean(query) });
        }} />
      </search>
      <section ref={tools} className="trh-sec trh-tools">
        <section {...filtersLens.hostProps} onFocusCapture={revealCatalogControl} className="trh-chips lg-glide-host" aria-label="Фильтры каталога">
          {filtersLens.lens}
          <FilterMenu
            sort={filter.sort ?? 'recommended'}
            onSort={(sort) => set({ sort })}
            value={{ durationMin:filter.durationMin,lessonFormat:filter.lessonFormat,lessonBudgetMax:filter.lessonBudgetMax,subjects: filter.subjects ?? (filter.subject ? [filter.subject] : []), priceMin: filter.priceMin ?? null, priceMax: filter.priceMax ?? null, readyNow: Boolean(filter.readyNow), hasIntro: Boolean(filter.hasIntro) }}
            options={SUBJECTS}
            onApply={(draft) => {
              set({ ...draft, readyNow: draft.readyNow || undefined, subject: undefined, hasIntro: draft.hasIntro || undefined });
              trackGoal('teacher_filter', { subject: draft.subjects.length > 1 ? 'multiple' : draft.subjects[0] ? safeChoice(draft.subjects[0]) : 'all' });
            }}
          />
          <button type="button" className={`chipf trh-ready-chip${filter.readyNow ? " on" : ""}`} aria-pressed={Boolean(filter.readyNow)} onClick={() => set({ readyNow: filter.readyNow ? undefined : true })}>Готовы помочь сейчас</button>
        </section>
        {appliedFilters.length > 0 && <div onFocusCapture={revealCatalogControl} className="trh-applied-filters" aria-label="Применённые фильтры">
          {appliedFilters.map((item, index) => <RemovableChoice key={item.label} className="trh-applied-filter" label={item.label}
            removeLabel={`Убрать фильтр: ${item.label}`} onRemove={() => recover(index, item.remove)} />)}
        </div>}
      </section>

      <div className={`trh-catalog-summary${fresh && total === 0 ? " trk-sr" : ""}`}>
        <output aria-atomic="true">
          {!fresh ? 'Ищем репетиторов…' : total != null ? count(total, 'репетитор', 'репетитора', 'репетиторов') : null}
          {sortDescription && total != null && fresh && <>{' '}<span className="trh-catalog-order muted">{sortDescription}</span></>}
        </output>
        {filterCount > 0 && total !== 0 && <button type="button" className="trh-text-action trh-summary-reset" aria-label="Сбросить фильтры" onClick={clearFilters}>Сбросить фильтры</button>}
      </div>
      <section ref={resultsRef} className="trh-sec trh-catalog-results" aria-label="Преподаватели" aria-busy={loading}>
        {error && !cursor ? <ErrorState text={error} onRetry={() => setAttempt((value) => value + 1)} /> : null}
        {!loading && total === 0 ? (
          <EmptyState icon="search" title="Репетиторы не найдены" text={suggestion ? `Возможно, вы искали «${suggestion}».` : emptyHint}
            actions={<>{suggestion ? <Button onClick={() => recover('search', () => set({ query: suggestion }))}>Исправить поиск</Button> : null}{filterCount > 0 ? <Button variant={emptyResetVariant} onClick={clearFilters}>Сбросить фильтры</Button> : filter.query ? <Button variant={emptyResetVariant} onClick={() => recover('search', () => set({ query: undefined }))}>Очистить поиск</Button> : null}
              {(!user || user.role === 'student') && <Button to="/me/requests/new" state={{ homeQuery: filter.query || selectedSubjects.join(', ') }} variant="line">Создать заявку</Button>}</>} />
        ) : (
          <TutorGrid tutors={visibleItems} onOpen={(tutorId) => {
            if (fresh && !location.hash) return markCatalogReturn(catalogKey, { search: location.search, scrollY: window.scrollY, tutorId, list });
          }}>
            {((!fresh && !initialUnfiltered) || (loading && cursor)) && Array.from({ length: 4 }, (_, i) => <span key={i} className="skel tutor-card-skeleton" aria-hidden="true" />)}

          </TutorGrid>
        )}
        {cursor && error && <ErrorState text="Не удалось загрузить ещё анкеты." onRetry={() => dispatch({ type: 'more-reset' })} />}
        {cursor && <div ref={sentinel} className="trh-sentinel" aria-hidden="true" />}
      </section>
    </PublicLayout>
  );
}

// Пререндер виден раньше обработчиков: ввод до гидрации потерялся бы при первом рендере.
// После гидрации (в том числе при смене query) поиск доступен сразу, без таймера.
const noSubscription = () => () => {};

function CatalogSearch({ query, onSearch }: { query: string; onSearch: (query: string) => void }) {
  const ready = useSyncExternalStore(noSubscription, () => true, () => false);
  // The browser owns unsubmitted text. Catalogue results and pagination can
  // re-render before WebKit delivers the next input event.
  const field = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState(query);
  const submitted = useRef(query);
  useLayoutEffect(() => {
    // Back/Forward restores the URL value; our own submission must not erase a newer edit.
    if (submitted.current === query) return;
    submitted.current = query;
    if (field.current) field.current.value = query;
    setInput(query);
  }, [query]);
  const submit = (value: string) => {
    submitted.current = value;
    if (field.current && field.current.value !== value) field.current.value = value;
    setInput(value);
    onSearch(value);
  };
  return <SearchField nativeDraft={field} disabled={!ready} value={input} onChange={setInput} onSubmit={submit} submitLabel="Найти" submitIconLabel="Найти репетитора" className="catalog-search-main" label="Поиск по предмету, теме или имени преподавателя" placeholder="Предмет, тема или имя" />;
}
