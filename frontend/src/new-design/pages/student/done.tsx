import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { bookingWhenLabel, minutes, rub } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { Button, Card, PageHeader, QueryView, lessonHref, lessonOutcomeTitle, studentLessonListPath } from '../../ui';
import './booking-glass.css';

/** Результат отвечает на три вопроса: что случилось, когда урок, куда идти дальше. */
export default function BookDonePage() {
  const [params] = useSearchParams();
  const lessonId = params.get('lesson')?.trim() ?? '';
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId));
  const unavailable = !lessonId || (!lesson.data && (lesson.status === 403 || lesson.status === 404));
  return (
    <AppLayout role="student" narrow>
      {!lesson.data && <PageHeader title={unavailable ? 'Запись не найдена' : 'Результат записи'} />}
      {unavailable ? (
        <div className="p-book-recovery" role="alert">
          <p>Актуальные записи доступны в списке уроков.</p>
          <Button to="/me/lessons">К моим урокам</Button>
        </div>
      ) : <QueryView query={lesson}>{(item) => <BookingResult lesson={item} />}</QueryView>}
    </AppLayout>
  );
}

function BookingResult({ lesson }: { lesson: Lesson }) {
  const active = lesson.status === 'confirmed' || lesson.status === 'pending';
  const introduction = lesson.kind === 'intro';
  const listPath = studentLessonListPath(lesson, useNow());
  return (
    <div className="p-book-outcome">
      <PageHeader title={lessonOutcomeTitle(lesson.status)} />
      <Card className="p-book-outcome-card">
        <h2>{lesson.tutorName}</h2>
        <p className="p-book-outcome-when">
          <time dateTime={lesson.start}>{bookingWhenLabel(lesson.start)}</time> <span>МСК</span>
        </p>
        <p className="muted p-book-outcome-facts">
          {lesson.subject} · {minutes(lesson.durationMin)} · {introduction ? 'бесплатное знакомство' : rub(lesson.price)}
        </p>
        {lesson.status === 'pending' && <p className="p-book-outcome-note">
          {lesson.confirmBy ? <>Ждём ответ репетитора до <time dateTime={lesson.confirmBy}>{bookingWhenLabel(lesson.confirmBy)}</time> МСК. Без ответа запись отменится.</> : 'Сообщим, когда репетитор ответит.'}
        </p>}
        <div className="p-book-outcome-actions">
          <Button to={lessonHref(lesson, 'student')}>Открыть запись</Button>
          {active && <Link to={`/me/chats/new?tutor=${encodeURIComponent(lesson.tutorId)}`} className="p-book-outcome-chat acc">Открыть чат</Link>}
        </div>
        {lesson.status === 'confirmed' && <p className="muted sm p-book-outcome-note">
          {!introduction && 'Оплата напрямую репетитору. '}Уточните в чате, где пройдёт занятие.
        </p>}
      </Card>
      <Link to={listPath} className="p-book-outcome-list acc">К урокам</Link>
    </div>
  );
}
