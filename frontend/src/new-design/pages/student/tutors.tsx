import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  QueryView,
  Status,
} from '../../ui';
import { MemberFacts, MemberIdentity } from '../shared/member-records';
import { lessonWhenLabel } from '../../lib/format';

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
  const { state } = useLocation();
  const returnId = (state as { myTutorId?: string } | null)?.myTutorId;
  const actions = useRef<HTMLDivElement>(null);
  const tutors = useQuery('my-tutors', () => api.listMyTutors());
  useEffect(() => {
    if (!returnId || !tutors.data) return;
    const frame = requestAnimationFrame(() => {
      const link = actions.current?.querySelector<HTMLAnchorElement>('a[href*="/teachers/"]') ?? actions.current?.querySelector('a');
      if (!link || document.activeElement !== document.body) return;
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [returnId, tutors.data]);
  return (
    <AppLayout role="student">
      <PageHeader
        title="Мои репетиторы"
      />
      <QueryView
        query={tutors}
        empty={(items) =>
          items.length ? null : (
            <EmptyState
              icon="book"
              title="Репетиторов пока нет"
              text="Здесь появятся репетиторы, к которым вы записались."
              actions={<Button to="/teachers">Найти репетитора</Button>}
            />
          )
        }
      >
        {(items) => (
          <div className="mr-list mr-roster">
            {items.map((t) => (
              <Card key={t.tutorId} as="article" className="mr-member-card">
                <MemberIdentity name={t.name} photo={t.photo} detail={t.subjects?.join(' · ') ?? t.subject} />
                <MemberFacts entries={[['Последний урок', t.lastLesson ? lessonWhenLabel(t.lastLesson) : 'Не было'], ['Проведено уроков', t.lessonsCount]]} />
                {t.profileVisible === false ? (
                  <>
                    <div className="mr-unavailable"><Status tone="neutral">Анкета сейчас недоступна</Status></div>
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
                    <Button to={`/me/chats/new?tutor=${encodeURIComponent(t.tutorId)}`} state={{ from: '/me/tutors' }}>Написать</Button>
                    <Button variant="line"
                      to={`/teachers/${t.tutorId}`}
                      state={{ back: '/me/tutors' }}
                      onClick={() => rememberTutor(t.tutorId)}
                    >Анкета</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
