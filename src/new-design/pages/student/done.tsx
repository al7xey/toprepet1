import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { useNow } from '../../lib/useNow';
import { minutes, rub, whenLabel } from '../../lib/format';
import { Button, Card, PageHeader, QueryView, Rows, Section, LessonStatus, Steps } from '../../ui';

/** «Запись отправлена»: что будет дальше. */
export default function BookDonePage() {
  const { id = '' } = useParams();
  const now = useNow();
  const [params] = useSearchParams();
  const lessonId = params.get('lesson') ?? '';
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId));
  return (
    <AppLayout role="student" narrow>
      <QueryView query={lesson} empty={() => null}>
        {(l) => (
          <div className="trk-book-flow trk-book-result">
            <div className="trk-book-done-heading"><PageHeader title="Запись отправлена" lead={<>Мы передали запись репетитору <b>{l.tutorName}</b>.</>} /><LessonStatus lesson={l} role="student" /></div>
            <Card>
              <Rows rows={[
                ['Когда', whenLabel(l.start)],
                ['Предмет', l.subject],
                ['Формат', l.kind === 'intro' ? 'Бесплатное знакомство' : 'Урок'],
                ['Длительность', minutes(l.durationMin)],
                ['Стоимость', l.price ? rub(l.price) : 'Бесплатно'],
              ]} />
            </Card>
            <Section title="Что дальше">
              <Steps size="s" items={[
                { title: 'Запись отправлена', text: l.kind === 'intro' ? 'Знакомство бесплатное, оплата не нужна.' : api.mode === 'mock' ? 'Деньги не списывались. Это тестовая запись.' : l.payment === 'hold' ? 'Деньги заморожены на карте, пока репетитор не ответит.' : 'Запись создана, стоимость занятия указана выше.', state: 'done' },
                { title: l.status === 'pending' ? 'Репетитор подтверждает' : l.status === 'confirmed' || l.status === 'completed' ? 'Репетитор подтвердил' : 'Статус записи обновлён', text: l.status === 'pending' ? (l.confirmBy ? `Ответ ожидается до ${whenLabel(l.confirmBy)}. Если репетитор не ответит, запись отменится.` : 'Мы сообщим, как только репетитор ответит.') : 'Подробности и актуальный статус доступны в карточке урока.', state: l.status === 'pending' ? 'current' : ['confirmed', 'completed'].includes(l.status) ? 'done' : 'bad' },
                { title: 'Ссылка на урок', text: l.status === 'completed' ? 'Занятие завершено.' : l.status === 'confirmed' && l.meetingUrl && now >= new Date(l.start).getTime() - 600_000 ? 'Ссылка доступна в карточке урока.' : l.status === 'pending' || l.status === 'confirmed' ? 'После подтверждения ссылка появится в карточке урока за 10 минут до начала.' : 'Ссылка недоступна для этой записи.', state: l.status === 'completed' ? 'done' : 'todo' },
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
