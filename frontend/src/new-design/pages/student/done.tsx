import {LessonLocalTime} from './lesson-local-time';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { bookingWhenLabel, minutes, lessonFee } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { Avatar, Button, Card, MissingRecord, PageHeader, QueryView, lessonHref, lessonOutcomeTitle, studentLessonListPath } from '../../ui';
import './booking-glass.css';

/** Результат отвечает на три вопроса: что случилось, когда урок, куда идти дальше. */
export default function BookDonePage() {
  const {id: routeTutor} = useParams();
  const [params] = useSearchParams();
  const lessonId = params.get('lesson')?.trim() ?? '';
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId));
  const unavailable = !lessonId || lesson.status === 403 || lesson.status === 404;
  return (
    <AppLayout role="student" narrow>
      {!unavailable && !lesson.data && <PageHeader title="Результат записи" />}
      {unavailable ? (
        <MissingRecord title="Запись не найдена" to="/me/lessons" action="К моим урокам" text="Актуальные записи доступны в списке уроков." />
      ) : <QueryView query={lesson}>{(item) => item.tutorId !== routeTutor
            ? <Navigate replace to={'/book/'+encodeURIComponent(item.tutorId)+'/done?lesson='+encodeURIComponent(item.id)} />
            : <BookingResult lesson={item} />}</QueryView>}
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
        <h2 className="p-book-receipt-name"><Avatar name={lesson.tutorName} photo={lesson.tutorPhoto} size={48} />{lesson.tutorName}</h2>
        <p className="p-book-outcome-when">
          <time dateTime={lesson.start}>{bookingWhenLabel(lesson.start)}</time> <span>МСК</span> <LessonLocalTime start={lesson.start} />
        </p>
        <p className="muted p-book-outcome-facts">
          {lesson.subject} · {minutes(lesson.durationMin)} · {introduction ? 'бесплатное знакомство' : lessonFee(lesson.price)}
        </p>
        {lesson.status === 'pending' && <p className="p-book-outcome-note">
          {lesson.confirmBy ? <>Ждём ответ репетитора до <time dateTime={lesson.confirmBy}>{bookingWhenLabel(lesson.confirmBy)}</time> МСК. Без ответа запись отменится.</> : 'Сообщим, когда репетитор ответит.'}
        </p>}
        <div className="p-book-outcome-actions">
          <Button to={lessonHref(lesson, 'student')}>Открыть запись</Button>
          {active && <Button to={`/me/chats/new?tutor=${encodeURIComponent(lesson.tutorId)}`} variant="line">Открыть чат</Button>}
        </div>
        {lesson.status === 'confirmed' && <p className="muted sm p-book-outcome-note">
          {!introduction && lesson.price > 0 && 'Оплата напрямую репетитору. '}
          {lesson.agreedFormat === 'in_person' ? 'Адрес очного урока согласуйте в чате.' :
            lesson.agreedFormat === 'online' ? 'Ссылку на онлайн-урок согласуйте в чате.' : 'Место или ссылку на урок согласуйте в чате.'}
        </p>}
      </Card>
      <Button to={listPath} variant="line">К урокам</Button>
    </div>
  );
}
