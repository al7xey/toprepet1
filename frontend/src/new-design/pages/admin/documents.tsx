import '../shared/workspace-records.css';
import { useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, EmptyState, PageHeader, QueryView, SearchField } from '../../ui';
import { Document } from './document';
import { QueueAccessLost, queueAccessLost } from './queue-access';
import {queueSearch} from './queue-search';

export default function DocumentsPage() {
  const [params, setParams] = useSearchParams();
  const cursor = params.get('cursor') ?? '';
  const [query,setQuery]=useState('');
  const { state } = useLocation();
  const previous = Array.isArray(state?.documentPages) ? (state.documentPages as unknown[]).filter((entry): entry is string => typeof entry === 'string') : [];
  function turnPage(next: string, trail: string[]) {
    // Search only applies to the current page; an old local query must not hide the next page.
    setQuery('');
    setParams(next ? { cursor: next } : {}, {state:{documentPages: trail}});
    title.current?.focus({preventScroll:true});
    title.current?.scrollIntoView({block:'center',behavior:'instant'});
  }
  const queue = useQuery('admin-documents-' + cursor, () =>
    api.adminDocuments(cursor),
  );
  const title = useRef<HTMLHeadingElement>(null);
  const retry = () => {
    title.current?.focus();
    queue.reload();
  };
  if (queueAccessLost(queue.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Проверка документов"/>
    <QueueAccessLost/>
  </AppLayout>;
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading" title="Проверка документов" titleRef={title} actions={<>
        {previous.length > 1 && <Button variant="line" onClick={()=>turnPage(previous[previous.length-1],previous.slice(0,-1))}>Предыдущая страница</Button>}
        {cursor && (
          <Button variant="line" onClick={() => turnPage('',[])}>
            К началу очереди
          </Button>
        )}
        {!queue.error && <Button variant="line" aria-disabled={queue.loading} aria-busy={queue.loading}
          onClick={() => { if (!queue.loading) queue.reload(); }}>
          {queue.loading ? 'Обновляем очередь…' : 'Обновить очередь'}
        </Button>}
      </>} />
      {queue.data && queue.data.items.length>0&&<div className="admin-queue-tools admin-queue-tools--search">
        <SearchField label="Поиск на странице документов" placeholder="Репетитор или документ" value={query} onChange={setQuery}/>
        <div className="admin-queue-summary"><output>{cursor?previous.length?`Страница ${previous.length+1}`:'Текущая страница':'Страница 1'} · Найдено: {queue.data.items.filter(d=>queueSearch(query,d.tutorName,d.title)).length} из {queue.data.items.length}</output></div>
      </div>}
      <QueryView query={{ ...queue, reload: retry }} empty={()=>null}>
        {(page) => {
          const matches=(doc:typeof page.items[number])=>queueSearch(query,doc.tutorName,doc.title);
          const hasResults=page.items.some(matches);
          return <div className="wr-records">
            {!hasResults&&<EmptyState icon={query.trim()?'search':'doc'} title={query.trim()?'Документы не найдены на этой странице':cursor?'На этой странице документов нет':'Документы проверены'} text={query.trim()?'Поиск выполняется только по выбранной странице.':undefined} actions={query.trim()?<Button variant="line" onClick={()=>setQuery('')}>Все документы на странице</Button>:undefined}/>}
            {page.items.map((doc) => (
              <Card key={doc.id} className={matches(doc)?'admin-document-card':'admin-document-card admin-queue-hidden'}>
                <p className="muted wr-record-author"><span>Репетитор:</span> <b>{doc.tutorName}</b></p>
                <Document document={doc} loadCurrent={async (id) => (await api.adminDocuments(cursor)).items.find((item) => item.id === id)}
                  onModerated={(next) => queue.setData((prev) => ({
                    items:(prev?.items??[]).map(item=>item.id===next.id&&item.revision<=next.revision?{...item,...next}:item),
                    nextCursor:prev?.nextCursor??null,
                  }))}/>
              </Card>
            ))}
            {page.nextCursor&&<div className="trk-actions"><Button onClick={()=>turnPage(page.nextCursor!,[...previous,cursor])}>Следующие документы</Button></div>}
          </div>;
        }}
      </QueryView>
    </AppLayout>
  );
}
