import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { minutes, rub, bookingWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, PageHeader, QueryView, Rows, Section, LessonStatus, Steps } from '../../ui';

/** Подтверждённая запись или ещё ожидающий отклик: что будет дальше. */
export default function BookDonePage() {
  const [params] = useSearchParams();
  const lessonId = params.get('lesson')?.trim() ?? '';
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId));
  const unavailable = !lessonId || (!lesson.data && (lesson.status === 403 || lesson.status === 404));
  return (
    <AppLayout role="student" narrow>
      {!lesson.data && <PageHeader title="Результат записи" />}
      {unavailable ? (
        <div className="trk-book-flow" role="alert">
          <EmptyState icon="cal" title="Запись не найдена" text="Проверьте актуальные записи в списке уроков."
            actions={<Button to="/me/lessons">К моим урокам</Button>} />
        </div>
      ) : <QueryView query={lesson}>
        {(l) => (
          <div className="trk-book-flow trk-book-result">
            <div className="trk-book-done-heading"><PageHeader title={l.status === 'confirmed' ? 'Запись подтверждена' : 'Запись отправлена'} /><LessonStatus lesson={l} role="student" /></div>
            <Card>
              <Rows rows={[
                ['Репетитор', l.tutorName],
                ['Когда (МСК)', bookingWhenLabel(l.start)],
                ['Предмет', l.subject],
                ['Формат', l.kind === 'intro' ? 'Бесплатное знакомство' : 'Урок'],
                ['Длительность', minutes(l.durationMin)],
                ['Стоимость', l.kind === 'intro' ? 'Бесплатно' : rub(l.price)],
              ]} />
            </Card>
            <Section title="Что дальше">
              <Steps size="s" items={[
                { title: l.status === 'confirmed' ? 'Время закреплено за вами' : 'Запись отправлена', text: l.kind === 'intro' ? 'Знакомство бесплатное, оплата не нужна.' : 'Оплату занятия согласуйте с репетитором напрямую. TopRepet не списывает деньги за урок.', state: 'done' },
                ...(l.status === 'pending' ? [{ title: 'Репетитор подтверждает', text: l.confirmBy ? `Ответ ожидается до ${bookingWhenLabel(l.confirmBy)} МСК. Если репетитор не ответит, запись отменится.` : 'Мы сообщим, как только репетитор ответит.', state: 'current' as const }] : []),
                ...(!['pending', 'confirmed'].includes(l.status) ? [{ title: 'Статус записи обновлён', text: 'Подробности и актуальный статус доступны в карточке урока.', state: l.status === 'completed' ? 'done' as const : 'bad' as const }] : []),
                ...(['pending', 'confirmed'].includes(l.status) ? [{ title: 'Обсудите занятие', text: l.status === 'confirmed' ? 'Сообщение о записи уже в чате. Там можно уточнить формат занятия. Видеозвонка на TopRepet нет.' : 'Формат занятия можно уточнить в чате. Видеозвонка на TopRepet нет.', state: 'todo' as const }] : []),
              ]} />
            </Section>
            <div className="trk-book-result-actions">
              <Button to="/me/lessons" size="lg" block>Мои уроки</Button>
              <Button to={`/me/lessons/${l.id}`} variant="line" size="lg" block>Открыть запись</Button>
              <Button to={`/me/chats/new?tutor=${encodeURIComponent(l.tutorId)}`} variant="fill" size="lg" block icon="chat">{l.status === 'confirmed' ? 'Открыть чат' : 'Написать репетитору'}</Button>
            </div>
          </div>
        )}
      </QueryView>}
    </AppLayout>
  );
}
