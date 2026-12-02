import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { subjects } from '../../../entities/lesson';
import { api, staticTutors, type TutorFilter } from '../../api';
import { safeChoice, trackGoal } from '../../../shared/lib/analytics';
import { PublicLayout } from '../../layout/layouts';
import { readCatalogFilter, writeCatalogFilter } from '../../lib/catalog-filter';
import { useSession } from '../../api/session';
import { CatalogMetadata } from '../../../app/catalog-metadata';
import { CATALOG_PAGE_SIZE as PAGE, listReducer, type ListState } from '../../lib/catalog-list';
import { Button, Dropdown, EmptyState, ErrorState, FilterMenu, Icon, PageHeader, SearchField, TutorGrid } from '../../ui';

const SUBJECTS = subjects.filter((s) => s !== 'Другой предмет');
const SORTS = [{ value: 'recommended', label: 'Рекомендуемые' }, { value: 'price_asc', label: 'Сначала дешевле' }, { value: 'price_desc', label: 'Сначала дороже' }] as const;
export default function CatalogPage() {
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  const filter = useMemo(() => readCatalogFilter(new URLSearchParams(search), SUBJECTS), [search]);
  const setFilter = (next: TutorFilter, replace = true) => setParams(writeCatalogFilter(params, next), { replace });
  const [attempt, setAttempt] = useState(0);
  const [list, dispatch] = useReducer(listReducer, undefined, (): ListState => ({ key: '', items: staticTutors().slice(0, PAGE), total: null, cursor: null, more: false, error: null }));
  const sentinel = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(filter) + attempt;
  const fresh = list.key === key;
  const { items, total, cursor } = list;
  const loading = !fresh || list.more;
  const error = fresh ? list.error : null;
  // The build snapshot is valid only for the unfiltered catalogue. Never let a
  // quick click on stale results open an unrelated tutor while filters load.
  const initialUnfiltered = list.key === '' && !filter.query && !filter.subject && filter.priceMin == null && filter.priceMax == null && !filter.hasIntro && filter.sort === 'recommended';
  const visibleItems = fresh || initialUnfiltered ? items : [];

  // первая страница при смене фильтров
  useEffect(() => {
    let alive = true;
    const k = key;
    api.listTutors({ ...filter, limit: PAGE }).then(
      (page) => { if (alive) dispatch({ type: 'first', key: k, items: page.items, total: page.total, cursor: page.nextCursor }); },
      (e: Error) => { if (alive) dispatch({ type: 'fail', key: k, message: e.message }); },
    );
    return () => { alive = false; };
  }, [filter, key]);

  // следующие страницы — автоматически при прокрутке
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !cursor || !fresh) return;
    let alive = true;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      dispatch({ type: 'more-start' });
      api.listTutors({ ...filter, limit: PAGE, cursor }).then(
        (page) => { if (alive) dispatch({ type: 'more', items: page.items, cursor: page.nextCursor }); },
        (e: Error) => { if (alive) dispatch({ type: 'more-fail', message: e.message }); },
      );
    }, { rootMargin: '1600px 0px' });
    io.observe(node);
    return () => { alive = false; io.disconnect(); };
  }, [cursor, fresh, filter]);

  const set = (patch: Partial<TutorFilter>) => setFilter({ ...filter, ...patch, cursor: null });
  const filterCount = Number(Boolean(filter.subject)) + Number(filter.priceMin != null || filter.priceMax != null) + Number(Boolean(filter.hasIntro));
  const clearFilters = () => setFilter({ sort: filter.sort, query: filter.query });

  return (
    <PublicLayout tight>
      <CatalogMetadata tutors={visibleItems} />
      <PageHeader title="Топ репеты" />

      <search className="trh-sec trh-tools">
        <CatalogSearch key={filter.query ?? ''} query={filter.query ?? ''} onSearch={(query) => { if (query !== (filter.query ?? '')) setFilter({ ...filter, query: query || undefined }, false); trackGoal('teacher_search', { has_query: Boolean(query) }); }} />
        <div className="trh-chips">
          <FilterMenu
            count={filterCount}
            value={{ subject: filter.subject ?? null, priceMin: filter.priceMin ?? null, priceMax: filter.priceMax ?? null, hasIntro: Boolean(filter.hasIntro) }}
            options={SUBJECTS}
            onApply={(draft) => {
              set({ ...draft, hasIntro: draft.hasIntro || undefined });
              trackGoal('teacher_filter', { subject: draft.subject ? safeChoice(draft.subject) : 'all' });
            }}
          />
          <Dropdown label="Сортировка" icon="sort" value={filter.sort ?? 'recommended'} options={SORTS.map((s) => ({ ...s }))} onChange={(v) => set({ sort: (v ?? 'recommended') as TutorFilter['sort'] })} align="right" fixedLabel />
        </div>
        <AppliedFilters active={filterCount > 0} filter={filter} onRemove={(patch) => set(patch)} onClear={clearFilters} />
      </search>

      <section className="trh-sec" aria-label="Преподаватели" aria-busy={loading}>
        {error ? <ErrorState text={error} onRetry={() => setAttempt((value) => value + 1)} /> : null}
        {!loading && total === 0 ? (
          <EmptyState icon="search" title="Репетиторы не найдены" text="Попробуйте изменить запрос или фильтры."
            actions={<>{filterCount > 0 ? <Button onClick={clearFilters}>Сбросить фильтры</Button> : filter.query ? <Button onClick={() => set({ query: undefined })}>Очистить поиск</Button> : null}
              {(!user || user.role === 'student') && <Button to="/me/requests/new" variant="line">Создать заявку</Button>}</>} />
        ) : (
          <TutorGrid tutors={visibleItems}>
            {((!fresh && !initialUnfiltered) || (loading && cursor)) && Array.from({ length: 4 }, (_, i) => <span key={i} className="skel tutor-card-skeleton" aria-hidden="true" />)}

          </TutorGrid>
        )}
        {cursor && <div ref={sentinel} className="trh-sentinel" aria-hidden="true" />}
      </section>
    </PublicLayout>
  );
}


function CatalogSearch({ query, onSearch }: { query: string; onSearch: (query: string) => void }) {
  const [input, setInput] = useState(query);
  return <SearchField value={input} onChange={setInput} onSubmit={onSearch} label="Поиск по предмету, теме или имени преподавателя" placeholder="Предмет или имя" submitLabel="Найти" />;
}

/** Применённые фильтры капсулами: каждый снимается отдельно. */
function AppliedFilters({ active, filter, onRemove, onClear }: { active: boolean; filter: TutorFilter; onRemove: (patch: Partial<TutorFilter>) => void; onClear: () => void }) {
  const chips: { key: string; label: string; patch: Partial<TutorFilter> }[] = [];
  if (filter.subject) chips.push({ key: 'subject', label: filter.subject, patch: { subject: undefined } });
  if (filter.hasIntro) chips.push({ key: 'intro', label: 'Бесплатное знакомство', patch: { hasIntro: undefined } });
  if (!active) return null;
  return (
    <ul className="trh-applied" aria-label="Выбранные фильтры">
      {chips.map((c) => (
        <li key={c.key}><button type="button" className="trh-applied-chip" onClick={() => onRemove(c.patch)} aria-label={`Убрать фильтр: ${c.label}`}>{c.label}<Icon name="x" /></button></li>
      ))}
      <li><button type="button" className="trh-applied-clear" onClick={onClear}>Сбросить все</button></li>
    </ul>
  );
}
