import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { minutes, rub, bookingWhenLabel } from '../../lib/format';
import { Button, Card, PageHeader, QueryView, Rows, Section, LessonStatus, Steps } from '../../ui';

/** «Запись отправлена»: что будет дальше. */
export default function BookDonePage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const lessonId = params.get('lesson') ?? '';
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId));
  return (
    <AppLayout role="student" narrow>
      <QueryView query={lesson} empty={() => null}>
        {(l) => (
          <div className="trk-book-flow trk-book-result">
            <div className="trk-book-done-heading"><PageHeader title="Запись отправлена" /><LessonStatus lesson={l} role="student" /></div>
            <Card>
              <Rows rows={[
                ['Когда (МСК)', bookingWhenLabel(l.start)],
                ['Предмет', l.subject],
                ['Формат', l.kind === 'intro' ? 'Бесплатное знакомство' : 'Урок'],
                ['Длительность', minutes(l.durationMin)],
                ['Стоимость', l.kind === 'intro' ? 'Бесплатно' : rub(l.price)],
              ]} />
            </Card>
            <Section title="Что дальше">
              <Steps size="s" items={[
                { title: 'Запись отправлена', text: l.kind === 'intro' ? 'Знакомство бесплатное, оплата не нужна.' : 'Оплату занятия согласуйте с репетитором напрямую. TopRepet не списывает деньги за урок.', state: 'done' },
                { title: l.status === 'pending' ? 'Репетитор подтверждает' : l.status === 'confirmed' || l.status === 'completed' ? 'Репетитор подтвердил' : 'Статус записи обновлён', text: l.status === 'pending' ? (l.confirmBy ? `Ответ ожидается до ${bookingWhenLabel(l.confirmBy)} МСК. Если репетитор не ответит, запись отменится.` : 'Мы сообщим, как только репетитор ответит.') : 'Подробности и актуальный статус доступны в карточке урока.', state: l.status === 'pending' ? 'current' : ['confirmed', 'completed'].includes(l.status) ? 'done' : 'bad' },
                ...(['pending', 'confirmed'].includes(l.status) ? [{ title: 'Обсудите занятие', text: 'Формат занятия можно уточнить в чате. Видеозвонка на TopRepet нет.', state: 'todo' as const }] : []),
              ]} />
            </Section>
            <div className="trk-book-result-actions">
              <Button to="/me/lessons" size="lg" block>Мои уроки</Button>
              <Button to={`/me/lessons/${l.id}`} variant="line" size="lg" block>Открыть запись</Button>
              <Button to={`/me/chats/new?tutor=${id}`} variant="fill" size="lg" block icon="chat">Написать репетитору</Button>
            </div>
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
