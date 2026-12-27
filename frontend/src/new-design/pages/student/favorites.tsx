import {useLayoutEffect, useRef, useState} from 'react';
import {useFavorites} from '../../lib/favorites';
import {count} from '../../lib/format';
import {AppLayout} from '../../layout/layouts';
import {Button, EmptyState, ErrorState, LoadingList, PageHeader, SearchField, TutorGrid} from '../../ui';

export default function FavoritesPage() {
  const favorites = useFavorites();
  const [query, setQuery] = useState('');
  const grid = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const last = useRef<{id:string; index:number} | null>(null);
  const list = favorites?.list;
  const normalized = query.trim().toLocaleLowerCase('ru-RU');
  const matches = list?.filter(t => !normalized || [t.name,...t.subjects].some(value => value.toLocaleLowerCase('ru-RU').includes(normalized)));
  useLayoutEffect(() => {
    const target = last.current;
    if (!target || !list || list.some(item => item.id === target.id)) return;
    last.current = null;
    // Do not steal focus from an input, the dock, or another control.
    if(document.activeElement !== document.body) return;
    const hearts = grid.current?.querySelectorAll<HTMLButtonElement>('.fav-heart');
    (hearts?.[Math.min(target.index,hearts.length-1)] ?? heading.current)?.focus({preventScroll:true});
  },[list]);
  return <AppLayout role="student">
    <PageHeader title="Избранное" titleRef={heading} />
    {favorites?.error ? <ErrorState text={favorites.error} onRetry={favorites.reload} /> :
      !list ? <LoadingList rows={2} /> : list.length ? <>
        {(list.length > 3 || query) && <SearchField value={query} onChange={setQuery}
          label="Поиск в избранном" placeholder="Имя или предмет" />}
        <p className="muted sm" role="status">{normalized ? `Найдено: ${matches?.length ?? 0} из ${list.length}` : count(list.length,'сохраненная анкета','сохраненные анкеты','сохраненных анкет')}</p>
        {matches?.length ? <div ref={grid} onFocusCapture={event => {
          const button=event.target.closest('.fav-heart');
          if (!button) {last.current=null;return;}
          const hearts = Array.from(event.currentTarget.querySelectorAll('.fav-heart'));
          const id=button.closest('.fav-card-wrap')?.querySelector<HTMLElement>('[data-tutor-id]')?.dataset.tutorId;
          if(id) last.current={id,index:hearts.indexOf(button)};
        }}><TutorGrid tutors={matches} /></div>
          : <EmptyState icon="search" title="Таких анкет в избранном нет" text="Проверьте имя или попробуйте другой предмет."
            actions={<Button variant="line" onClick={()=>setQuery('')}>Сбросить поиск</Button>} />}
      </> : <EmptyState icon="heart" title="Пока никого не сохранили" text="Нажмите на сердце рядом с репетитором, чтобы вернуться к его анкете."
        actions={<Button to="/teachers">Найти репетитора</Button>} />}
  </AppLayout>;
}
