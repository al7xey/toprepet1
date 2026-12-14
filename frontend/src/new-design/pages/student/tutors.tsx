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
  Person,
  QueryView,
  Rows,
} from '../../ui';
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
      const link = actions.current?.querySelector('a');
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
          <div className="trk-list">
            {items.map((t) => (
              <Card key={t.tutorId}>
                <Person name={t.name} photo={t.photo} sub={t.subject} />
                <Rows
                  rows={[
                    ['Уроков', String(t.lessonsCount)],
                    [
                      'Последний урок',
                      t.lastLesson ? lessonWhenLabel(t.lastLesson) : 'Не было',
                    ],
                  ]}
                />
                {t.profileVisible === false ? (
                  <>
                    <p className="muted sm">Анкета сейчас недоступна</p>
                    <div className="trk-actions" ref={returnId === t.tutorId ? actions : undefined}>
                      {t.conversationId ? (
                        <Button to={`/me/chats/${encodeURIComponent(t.conversationId)}`}>Открыть переписку</Button>
                      ) : (
                        <Button variant="line" to="/teachers">Найти другого репетитора</Button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="trk-actions" ref={returnId === t.tutorId ? actions : undefined}>
                    <Button
                      to={`/teachers/${t.tutorId}`}
                      state={{ back: '/me/tutors' }}
                      onClick={() => rememberTutor(t.tutorId)}
                    >
                      Открыть анкету
                    </Button>
                    <Button variant="line" to={`/me/chats/new?tutor=${encodeURIComponent(t.tutorId)}`}>
                      Написать
                    </Button>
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
