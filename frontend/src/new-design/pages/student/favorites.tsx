import {useEffect,useLayoutEffect, useRef, useState} from 'react';
import {StudentWindow} from './list-window';
import {useSession} from '../../api/session';
import {useFavorites} from '../../lib/favorites';
import {count} from '../../lib/format';
import {AppLayout} from '../../layout/layouts';
import {Button, EmptyState, ErrorState, LoadingList, PageHeader, SearchField, TutorGrid} from '../../ui';

export default function FavoritesPage() {
  const favorites = useFavorites();
  const {user}=useSession();
  const storageKey=user ? 'toprepet-favorites-query:'+user.id : null;
  const [savedQuery, saveQuery] = useState<{owner:string|null; query:string}>(() => {
    try {return {owner:storageKey,query:storageKey ? sessionStorage.getItem(storageKey) ?? '' : ''}}
    catch {return {owner:storageKey,query:''}}
  });
  const query=savedQuery.owner===storageKey ? savedQuery.query : '';
  const setQuery=(value:string)=>{
    saveQuery({owner:storageKey,query:value});
    try {if(storageKey) {if(value) sessionStorage.setItem(storageKey,value);else sessionStorage.removeItem(storageKey)}} catch { /* local search still works */ }
  };
  const grid = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const restored = useRef(false);
  const last = useRef<{id:string; index:number} | null>(null);
  const list = favorites?.list;
  if(list?.length===0&&query)saveQuery({owner:storageKey,query:''});
  const normalize=(text:string)=>text.trim().toLocaleLowerCase('ru-RU').replaceAll('ё','е');
  const normalized = normalize(query);
  useEffect(()=>{
    // When the whole shortlist is removed, an old filter must not hide a newly saved tutor.
    if(list?.length===0 && storageKey)try{sessionStorage.removeItem(storageKey)}catch{/* optional */}
  },[list?.length,query,storageKey]);
  const matches = list?.filter(t => !normalized || [t.name,...t.subjects].some(value => normalize(value).includes(normalized)));
  useLayoutEffect(() => {
    if(!list || restored.current || !storageKey) return;
    restored.current=true;
    try {
      const key=storageKey+':last-opened';
      const id=sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      if(!id || document.activeElement!==document.body) return;
      const link=[...grid.current?.querySelectorAll<HTMLAnchorElement>('[data-tutor-id]') ?? []].find(item=>item.dataset.tutorId===id);
      if(link){link.focus({preventScroll:true});link.scrollIntoView({block:'center',behavior:'instant'})}
    } catch { /* navigating back is always available without storage */ }
  },[list,storageKey]);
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
        <output className="muted sm">{normalized ? `Найдено: ${matches?.length ?? 0} из ${list.length}` : count(list.length,'сохраненная анкета','сохраненные анкеты','сохраненных анкет')}</output>
        {matches?.length ? <StudentWindow items={matches} scope="favorites" selector=".fav-card-wrap">{visible=><div ref={grid} onClickCapture={event=>{
          const link=(event.target as Element).closest<HTMLElement>('[data-tutor-id]');
          if(link?.dataset.tutorId && storageKey)try{sessionStorage.setItem(storageKey+':last-opened',link.dataset.tutorId)}catch{/* optional restore */}
        }} onFocusCapture={event => {
          const button=event.target.closest('.fav-heart');
          if (!button) {last.current=null;return;}
          const hearts = Array.from(event.currentTarget.querySelectorAll('.fav-heart'));
          const id=button.closest('.fav-card-wrap')?.querySelector<HTMLElement>('[data-tutor-id]')?.dataset.tutorId;
          if(id) last.current={id,index:hearts.indexOf(button)};
        }}><TutorGrid tutors={visible} /></div>}</StudentWindow>
          : <EmptyState icon="search" title="Таких анкет в избранном нет" text="Проверьте имя или попробуйте другой предмет."
            actions={<Button variant="line" onClick={()=>setQuery('')}>Сбросить поиск</Button>} />}
      </> : <EmptyState icon="heart" title="Пока никого не сохранили" text="Нажмите на сердце рядом с репетитором, чтобы вернуться к его анкете."
        actions={<Button to="/teachers">Найти репетитора</Button>} />}
  </AppLayout>;
}
