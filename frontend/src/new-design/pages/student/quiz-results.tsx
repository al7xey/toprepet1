import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { studyTopicKey } from '../../api/study';
import { Card, Button, QueryView } from '../../ui';

const PAGE_SIZE = 3;

export function QuizResults({ studentId, timezone }: { studentId: string; timezone?: string }) {
  const query = useQuery('study-results:' + studentId, () => api.listStudyResults());
  const [limit, setLimit] = useState(PAGE_SIZE);
  const title = useRef<HTMLHeadingElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#study-results') title.current?.focus();
  }, [hash]);
  return (
    <section className="trk-profile-quiz" aria-labelledby="study-results">
      <Card>
        <h2 className="h2 trh-h2" id="study-results" ref={title} tabIndex={-1}>Результаты тестов</h2>
        <QueryView query={query} loading={<output className="muted">Загружаем результаты…</output>}>
          {(rows) => rows.length ? <>
            <ul className="trk-profile-quiz-list">
              {rows.slice(0, limit).map((r) => (
                <li key={studyTopicKey(r)}>
                  <div><strong>{r.title}</strong><small className="muted">{r.subject} · <time dateTime={r.checkedAt}>{new Date(r.checkedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: timezone })}</time></small></div>
                  <span className="trk-profile-score"><span className="trk-sr">Верных ответов: </span><b>{r.score} из {r.total}</b></span>
                </li>
              ))}
            </ul>
            {rows.length > limit && <Button variant="line" size="s" onClick={() => setLimit((n) => n + PAGE_SIZE)}>Показать ещё</Button>}
          </> : <div className="trk-profile-quiz-empty"><p className="muted">Вы ещё не проходили тесты.</p><Link to="/learn">Выбрать тест</Link></div>}
        </QueryView>
      </Card>
    </section>
  );
}
