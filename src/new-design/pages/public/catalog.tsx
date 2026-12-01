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
import { Button, Dropdown, EmptyState, ErrorState, FilterMenu, Icon, PageHeader, SearchField, Skeleton, TutorGrid } from '../../ui';
import { rub } from '../../lib/format';

const SUBJECTS = subjects.filter((s) => s !== 'Другой предмет');
const SORTS = [{ value: 'recommended', label: 'Рекомендуемые' }, { value: 'price_asc', label: 'Сначала дешевле' }, { value: 'price_desc', label: 'Сначала дороже' }] as const;
export default function CatalogPage() {
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => readCatalogFilter(params, SUBJECTS), [params]);
  const setFilter = (next: TutorFilter) => setParams(writeCatalogFilter(params, next));
  const [attempt, setAttempt] = useState(0);
  const [searchReset, setSearchReset] = useState(0);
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
  const reset = () => { setSearchReset((value) => value + 1); setFilter({ sort: filter.sort }); };

  return (
    <PublicLayout tight>
      <CatalogMetadata tutors={visibleItems} />
      <PageHeader title="Топ репеты" lead="Сравните анкеты и выберите время. Знакомство с большинством репетиторов бесплатное." />

      <search className="trh-sec trh-tools">
        <CatalogSearch key={JSON.stringify([filter.query ?? '', searchReset])} query={filter.query ?? ''} onSearch={(query) => { set({ query: query || undefined }); trackGoal('teacher_search', { has_query: Boolean(query) }); }} />
        <div className="trh-chips">
          <FilterMenu
            active={Boolean(filter.subject || filter.priceMin || filter.priceMax || filter.hasIntro)}
            count={fresh ? total : null}
            subject={{ value: filter.subject ?? null, options: SUBJECTS, onChange: (v) => { set({ subject: v }); trackGoal('teacher_filter', { subject: v ? safeChoice(v) : 'all' }); } }}
            price={{ min: filter.priceMin ?? 0, max: filter.priceMax ?? 5000, onChange: (min, max) => set({ priceMin: min, priceMax: max }) }}
            bonus={{ label: 'Бесплатное знакомство', on: Boolean(filter.hasIntro), onToggle: () => set({ hasIntro: !filter.hasIntro || undefined }) }}
            onReset={() => setFilter({ sort: filter.sort, query: filter.query })}
          />
          <span className="trh-count" aria-live="polite">{fresh && total != null ? `${total} ${plural(total)}` : '\u00a0'}</span>
          <Dropdown label="Сортировка" icon="sort" value={filter.sort ?? 'recommended'} options={SORTS.map((s) => ({ ...s }))} onChange={(v) => set({ sort: (v ?? 'recommended') as TutorFilter['sort'] })} align="right" compact />
        </div>
        <AppliedFilters filter={filter} onRemove={(patch) => set(patch)} onClear={() => setFilter({ sort: filter.sort, query: filter.query })} />
      </search>

      <section className="trh-sec" aria-label="Преподаватели" aria-busy={loading}>
        {error ? <ErrorState text={error} onRetry={() => setAttempt((value) => value + 1)} /> : null}
        {!loading && total === 0 ? (
          <EmptyState icon="search" title="По вашему запросу преподавателей не нашлось" text={user?.role === 'student' ? 'Попробуйте другое имя, предмет или тему. Или опишите задачу в заявке: подходящие репетиторы откликнутся сами.' : 'Попробуйте другое имя, предмет или тему.'}
            actions={<><Button onClick={reset}>Показать всех</Button>{user?.role === 'student' && <Button to="/me/requests/new" variant="line">Создать заявку</Button>}</>} />
        ) : (
          <TutorGrid tutors={visibleItems}>
            {((!fresh && !initialUnfiltered) || (loading && cursor)) && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={360} radius={36} />)}
            {fresh && !cursor && !loading && visibleItems.length > 0 && user?.role !== 'tutor' && (
              <div className="trh-grid-promo">
                <span className="trh-grid-promo-ic"><Icon name="list" /></span>
                <b>Не нашли подходящего?</b>
                <span>Опишите задачу в заявке, и репетиторы откликнутся сами.</span>
                <Button to="/me/requests/new" variant="line">Создать заявку</Button>
              </div>
            )}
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

const plural = (n: number) => {
  const a = n % 10; const b = n % 100;
  if (a === 1 && b !== 11) return 'репетитор';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'репетитора';
  return 'репетиторов';
};

/** Применённые фильтры капсулами: каждый снимается отдельно. */
function AppliedFilters({ filter, onRemove, onClear }: { filter: TutorFilter; onRemove: (patch: Partial<TutorFilter>) => void; onClear: () => void }) {
  const chips: { key: string; label: string; patch: Partial<TutorFilter> }[] = [];
  if (filter.subject) chips.push({ key: 'subject', label: filter.subject, patch: { subject: undefined } });
  if (filter.priceMin != null || filter.priceMax != null) {
    const label = filter.priceMin != null && filter.priceMax != null ? `${rub(filter.priceMin)} – ${rub(filter.priceMax)}` : filter.priceMin != null ? `от ${rub(filter.priceMin)}` : `до ${rub(filter.priceMax ?? 0)}`;
    chips.push({ key: 'price', label, patch: { priceMin: undefined, priceMax: undefined } });
  }
  if (filter.hasIntro) chips.push({ key: 'intro', label: 'Бесплатное знакомство', patch: { hasIntro: undefined } });
  if (!chips.length) return null;
  return (
    <ul className="trh-applied" aria-label="Выбранные фильтры">
      {chips.map((c) => (
        <li key={c.key}><button type="button" className="trh-applied-chip" onClick={() => onRemove(c.patch)} aria-label={`Убрать фильтр: ${c.label}`}>{c.label}<Icon name="x" /></button></li>
      ))}
      {chips.length > 1 && <li><button type="button" className="trh-applied-clear" onClick={onClear}>Сбросить все</button></li>}
    </ul>
  );
}
