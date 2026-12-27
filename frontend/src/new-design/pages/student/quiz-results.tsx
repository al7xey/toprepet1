import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { practicePath } from '../../api/public-study';
import { studyTopicKey } from '../../api/study';
import { Card, Button, QueryView, QuizScore } from '../../ui';

import { DisclosureSummary } from '../../ui/disclosure';
import {QuizShare} from './quiz-share';
import type {StudyHistoryItem} from '../../api/types';

const PAGE_SIZE = 3;
function studyStamp(at: string, timeZone?: string, includeTime = false) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone,
    ...(includeTime ? {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'} as const : {}),
  }).format(new Date(at));
}

export function QuizResults({ studentId, timezone }: { studentId: string; timezone?: string }) {
  const query = useQuery('study-results:' + studentId, () => api.listStudyResults());
  const [limit, setLimit] = useState(PAGE_SIZE);
  const title = useRef<HTMLHeadingElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#study-results') title.current?.focus();
  }, [hash]);
  // An ordinary profile with a confirmed empty list needs no second CTA to /learn.
  // Keep data/error/loading states, direct result links, and the server attempt ledger.
  if (!query.loading && !query.error && query.data?.length === 0 && !api.studyAttempts && hash !== '#study-results') return null;
  return (
    <section className="trk-profile-quiz" aria-labelledby="study-results">
      <Card>
        <h2 className="h2 trh-h2" id="study-results" ref={title} tabIndex={-1}>Результаты тестов</h2>
        <QueryView query={query} loading={<output className="muted">Загружаем результаты…</output>}>
          {(rows) => rows.length ? <>
            <ul className="trk-profile-quiz-list">
              {rows.slice(0, limit).map((r) => (
                <li key={studyTopicKey(r) + (r.bundled ? ":practice" : ":published")}>
                  <Link to={practicePath({ ...r, included: r.bundled ? true : undefined })}><div><strong>{r.title}</strong><small className="muted">{r.subject}{r.bundled ? " · Практика" : ""} · <time dateTime={r.checkedAt}>{studyStamp(r.checkedAt,timezone)}</time></small></div>
                  <QuizScore score={r.score} total={r.total} compact /></Link>
                </li>
              ))}
            </ul>
            {rows.length > limit && <Button variant="line" size="s" aria-label="Показать ещё" onClick={() => setLimit((n) => n + PAGE_SIZE)}>Показать еще · {Math.min(rows.length-limit,PAGE_SIZE)}</Button>}
            {limit > PAGE_SIZE && <Button variant="line" size="s" onClick={() => {setLimit(PAGE_SIZE); title.current?.focus({preventScroll:true});title.current?.scrollIntoView({block:'center'});}}>Свернуть список</Button>}
          </> : <div className="trk-profile-quiz-empty"><p className="muted">Вы ещё не проходили тесты.</p><Button to="/learn" variant="line" size="s">Выбрать тест</Button></div>}
        </QueryView>
        {api.studyAttempts&&<AttemptLedger key={studentId} studentId={studentId} timezone={timezone}/>}
      </Card>
    </section>
  );
}

function AttemptLedger({studentId,timezone}:{studentId:string;timezone?:string}){
  const [share,setShare]=useState<StudyHistoryItem|null>(null);
  const [open,setOpen]=useState(false),[page,setPage]=useState(1);
  const q=useQuery(open?'quiz-attempts:'+studentId+':'+page:null,()=>api.studyAttempts!(page));
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><DisclosureSummary>История попыток</DisclosureSummary>
    {q.error?<Button variant="line" onClick={q.reload}>Повторить загрузку истории</Button>:!q.data?<output>Загружаем попытки…</output>:<>
      {!q.data.items.length&&<p>Сохранённых попыток пока нет.</p>}
      <ol className="study-attempts">{q.data.items.map(r=><li key={r.id}><strong>{r.title}</strong>
        <time className="muted sm" dateTime={r.checkedAt}>{studyStamp(r.checkedAt,timezone,true)}</time>
        <p>Результат: {r.score} из {r.total}</p>
        <p>{r.wrongPositions===null?'Старая оценка: отдельные ответы неизвестны.':r.wrongPositions.length?'Ошибки в вопросах: '+r.wrongPositions.map(i=>i+1).join(', '):'Без ошибок.'}</p><Button variant="line" size="s" onClick={()=>setShare(r)}>Поделиться результатом</Button></li>)}</ol>
      {(page>1||q.data.hasNext)&&<p className="muted sm">Страница {page}</p>}
      {page>1&&<Button variant="line" onClick={()=>setPage(page-1)}>Предыдущая страница</Button>}
      {q.data.hasNext&&<Button variant="line" onClick={()=>setPage(page+1)}>Следующая страница</Button>}
    </>}
    {share&&<QuizShare key={share.id} item={share} studentId={studentId} close={()=>setShare(null)}/>}
  </details>;
}
