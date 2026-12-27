import './student-workspace.css';
import {StudentWindow} from './list-window';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import {useSession} from '../../api/session';
import type { TutorSummary } from '../../api/types';
import { usePolling } from '../../lib/usePolling';
import { AppLayout } from '../../layout/layouts';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  QueryView,
  Status,
  SearchField,
} from '../../ui';
import { MemberFacts, MemberIdentity } from '../shared/member-records';
import { archivedLessonWhenLabel } from '../../lib/format';

// Запоминаем только идентификатор в этой записи истории. Не затираем путь из профиля.
function rememberTutor(tutorId: string) {
  try {
    const current = window.history.state;
    window.history.replaceState({ ...current, usr: { ...current?.usr, myTutorId: tutorId } }, '');
  } catch {
    // Если браузер ограничил запись, переход к анкете всё равно должен работать.
  }
}

export default function MyTutorsPage() {
  const { state, key } = useLocation();
  const returnId = (state as { myTutorId?: string } | null)?.myTutorId;
  const actions = useRef<HTMLDivElement>(null);
  const {user}=useSession();
  const searchKey='toprepet-my-tutors-search:'+user?.id;
  const [savedQuery,saveQuery]=useState(()=>{let value='';try{value=sessionStorage.getItem(searchKey)??''}catch{/* optional */}return {owner:searchKey,value}});
  const query=savedQuery.owner===searchKey?savedQuery.value:'';
  const setQuery=(value:string)=>{saveQuery({owner:searchKey,value});try{if(value)sessionStorage.setItem(searchKey,value);else sessionStorage.removeItem(searchKey)}catch{/* optional */}};
  const normalize=(text:string)=>text.trim().toLocaleLowerCase('ru-RU').replaceAll('ё','е');
  const term=normalize(query);
  const tutors = useQuery('my-tutors', () => api.listMyTutors());
  const reading = useRef(tutors.loading);
  const lastRefreshAt = useRef(-Infinity);
  useLayoutEffect(() => { reading.current = tutors.loading; }, [tutors.loading]);
  const refresh = () => {
    if (document.visibilityState !== 'visible' || reading.current || tutors.loading) return;
    reading.current = true; lastRefreshAt.current = Date.now(); tutors.reload();
  };
  usePolling(() => {
    // Retain a visible error until explicit Retry, instead of hiding it on a
    // coincident visibility event. The normal roster is a read-only refresh.
    if (!tutors.error && Date.now() - lastRefreshAt.current >= 1000) refresh();
  }, 60_000);
  const [unconfirmed, setUnconfirmed] = useState<{ data: TutorSummary[]; denied: boolean } | null>(null);
  const deniedNow = tutors.status === 401 || tutors.status === 403 || tutors.status === 404;
  if (tutors.error && tutors.data !== undefined) {
    const denied = deniedNow || Boolean(unconfirmed?.data === tutors.data && unconfirmed.denied);
    if (unconfirmed?.data !== tutors.data || unconfirmed.denied !== denied) setUnconfirmed({ data: tutors.data, denied });
  }
  if (!tutors.loading && !tutors.error && unconfirmed !== null) setUnconfirmed(null);
  const uncertain = !!tutors.error || (unconfirmed !== null && unconfirmed.data === tutors.data);
  // A transient failure may retain lesson history and an existing conversation;
  // a denied read must not restore private data on a subsequent failed Retry.
  const visibleData = deniedNow || (uncertain && unconfirmed?.denied) ? undefined : tutors.data;
  const roster = { ...tutors, data: visibleData, reload: refresh };
  const settledEmpty=!tutors.loading&&!tutors.error&&visibleData?.length===0;
  if(settledEmpty&&query)saveQuery({owner:searchKey,value:''});
  useEffect(()=>{if(settledEmpty)try{sessionStorage.removeItem(searchKey)}catch{/* optional */}},[settledEmpty,searchKey]);
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (!returnId || !visibleData) return;
    const returnKey = `${key}:${returnId}`;
    if (restored.current === returnKey) return;
    const frame = requestAnimationFrame(() => {
      restored.current = returnKey;
      const link = actions.current?.querySelector<HTMLAnchorElement>('a[href*="/teachers/"]') ?? actions.current?.querySelector('a');
      if (!link || document.activeElement !== document.body) return;
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [key, returnId, visibleData]);
  return (
    <AppLayout role="student">
      <PageHeader
        title="Мои репетиторы"
      />
      <QueryView
        query={roster}
        empty={(items) =>
          items.length ? null : (
            <EmptyState
              icon="book"
              title="Репетиторов пока нет"
              text="Здесь появятся репетиторы, к которым вы записались. Сохраненные анкеты находятся в избранном."
              actions={<><Button to="/teachers">Найти репетитора</Button><Button variant="line" to="/me/favorites">Избранное</Button></>}
            />
          )
        }
      >
        {(items) => {
          const filtered=items.filter(t=>!term||[t.name,t.subject,...t.subjects??[]].some(value=>value&&normalize(value).includes(term)));
          return <>
          {(items.length>5||query)&&<SearchField label="Поиск моих репетиторов" placeholder="Имя или предмет" value={query} onChange={setQuery}/>}
          {!filtered.length?<EmptyState icon="search" title="Репетиторы не найдены" text="Попробуйте другое имя или предмет." actions={<Button variant="line" onClick={()=>setQuery('')}>Сбросить поиск</Button>}/>:<StudentWindow items={filtered} scope="tutors" selector=".mr-member-card">{visible=><div className="mr-list mr-roster student-roster">
            {visible.map((t) => (
              <Card key={t.tutorId} as="article" className="mr-member-card">
                <MemberIdentity name={t.name} photo={t.photo} detail={t.subjects?.filter(Boolean).join(' · ') || t.subject || 'Предмет не указан'} />
                <MemberFacts entries={[['Последний урок', t.lastLesson ? archivedLessonWhenLabel(t.lastLesson) : 'Не было'], ['Уроков', t.lessonsCount]]} />
                {uncertain || t.profileVisible !== true ? (
                  <>
                    <div className="mr-unavailable"><Status tone="neutral">{uncertain ? 'Доступность анкеты не проверена' : 'Анкета сейчас недоступна'}</Status></div>
                    <div className="mr-actions" ref={returnId === t.tutorId ? actions : undefined}>
                      {t.conversationId ? (
                        <Button to={`/me/chats/${encodeURIComponent(t.conversationId)}`} state={{ from: '/me/tutors' }}>Открыть переписку</Button>
                      ) : (
                        <Button variant="line" to="/teachers">Найти другого репетитора</Button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mr-actions" ref={returnId === t.tutorId ? actions : undefined}>
                    <Button to={t.conversationId ? `/me/chats/${encodeURIComponent(t.conversationId)}` : `/me/chats/new?tutor=${encodeURIComponent(t.tutorId)}`} state={{ from: '/me/tutors' }}>Написать</Button>
                    <Button variant="line"
                      to={`/teachers/${t.tutorId}`}
                      state={{ back: '/me/tutors' }}
                      onClick={() => rememberTutor(t.tutorId)}
                    >Анкета</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>}</StudentWindow>}
          </>;
        }}
      </QueryView>
    </AppLayout>
  );
}
