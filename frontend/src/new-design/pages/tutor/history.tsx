import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { archivedLessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, ErrorState, PageHeader, QueryView, SearchField, Section, Status } from '../../ui';
import { TASK_LABEL } from '../shared/lesson-record';
import '../shared/member-records.css';
import { useStudentsBack } from './student-tools-navigation';

/** Записи, которыми ученики сами поделились. Права подтверждаются сервером при возврате и периодически на видимой странице. */
export default function TutorSharedHistoryPage() {
  const back = useStudentsBack();
  const userId = useSession().user?.id;
  const shared = useQuery(userId ? `shared-history-${userId}` : null, () => api.listSharedHistory());
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  const [requireFresh, setRequireFresh] = useState(false);
  const [search,setSearch]=useState('');
  const [visibleCounts,setVisibleCounts]=useState<Record<string,number>>({});
  const busy = useRef(shared.loading);
  useEffect(() => { busy.current = shared.loading; }, [shared.loading]);
  if (requireFresh && !shared.loading) setRequireFresh(false);
  const reload = shared.reload;
  useEffect(() => {
    if (!userId) return;
    let timer: number | undefined;
    const poll = () => {
      if (document.visibilityState !== 'visible' || busy.current) return;
      busy.current = true;
      reload();
    };
    const syncVisibility = () => {
      window.clearInterval(timer);
      const nowVisible = document.visibilityState === 'visible';
      setVisible(nowVisible);
      if (nowVisible) {
        // Never redisplay an old grant after a hidden tab returns; wait for
        // fresh server permission. Supersede any request that started earlier.
        setRequireFresh(true);
        busy.current = true;
        reload();
        timer = window.setInterval(poll, 30_000);
      }
    };
    if (document.visibilityState === 'visible') timer = window.setInterval(poll, 30_000);
    document.addEventListener('visibilitychange', syncVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', syncVisibility); };
  }, [userId, reload]);
  const denied = shared.status === 401 || shared.status === 403 || shared.status === 404;
  const retry = () => { setRequireFresh(true); reload(); };
  const display = {...shared, data: visible && !requireFresh && !shared.error ? shared.data : undefined, reload:retry};

  return (
    <AppLayout role="tutor">
      <PageHeader title="Истории учеников" back={back} />
      {shared.error ? <ErrorState text={denied ? 'Нет доступа' : 'Не удалось проверить доступ к учебным записям.'} onRetry={denied ? undefined : retry} /> : <QueryView query={display} empty={(items) => (items.length ? null : <EmptyState icon="book" title="Пока никто не поделился" text="Когда ученик решит показать вам записи прошлых занятий, они появятся здесь." />)}>
        {(items) => {
          const normalize=(text:string)=>text.toLocaleLowerCase('ru').replaceAll('ё','е').trim();
          const needle=normalize(search);
          const matches=items.flatMap(s=>!needle||normalize(s.studentName).includes(needle)?[s]:s.records.some(r=>normalize(r.subject).includes(needle))?[{...s,records:s.records.filter(r=>normalize(r.subject).includes(needle))}]:[]);
          return <>
          {(items.length>1||items.some(s=>s.records.length>4)||needle)&&<SearchField label="Поиск учебных записей" placeholder="Ученик или предмет" value={search} onChange={value=>{setSearch(value);setVisibleCounts({});}}/>}
          {needle&&<output className="muted sm">{matches.length?'Найдено записей: '+matches.reduce((n,s)=>n+s.records.length,0):'Записи не найдены'}</output>}
          {needle&&!matches.length&&<Button variant="line" size="s" onClick={()=>{setSearch('');setVisibleCounts({});}}>Все записи</Button>}
          {matches.map((s) => (
          <Section key={s.shareId} title={s.studentName} reveal={false}>
            <div className="mr-list">
              {!s.records.length && <p className="muted">Доступ открыт, но записей об уроках пока нет.</p>}
              {s.records.slice(0,visibleCounts[s.shareId]??8).map((r) => (
                <Card key={r.id} as="article" className="mr-history-record">
                  <header className="mr-history-head">
                    <div><h3 className="mr-title">{r.subject}, {r.tutorName}</h3>
                      <time dateTime={r.lessonStart}>{archivedLessonWhenLabel(r.lessonStart)}</time>
                    </div>
                    {r.nextTask && <Status tone="neutral">{TASK_LABEL[r.taskStatus]}</Status>}
                  </header>
                  <dl className="mr-history-detail">
                    <div><dt>Разобрали</dt><dd>{r.covered}</dd></div>
                    {r.difficulties && <div><dt>Трудности</dt><dd>{r.difficulties}</dd></div>}
                    {r.nextTask && <div><dt>Задание</dt><dd>{r.nextTask}</dd></div>}
                  </dl>
                </Card>
              ))}
              {s.records.length>(visibleCounts[s.shareId]??8)&&<Button variant="line" onClick={()=>setVisibleCounts(current=>({...current,[s.shareId]:(current[s.shareId]??8)+8}))}>Показать еще ({s.records.length-(visibleCounts[s.shareId]??8)})</Button>}
            </div>
          </Section>
          ))}</>;
        }}
      </QueryView>}
    </AppLayout>
  );
}
