import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { minutes, rub, timeLabel, whenLabel } from '../../lib/format';
import { Button, QueryView, Section, Status, Steps, SuccessBurst, Ticket } from '../../ui';

/** «Запись отправлена»: билет с датой и временем, что будет дальше и переход в «Мои уроки». */
export default function BookDonePage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const lessonId = params.get('lesson') ?? '';
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId));
  return (
    <AppLayout role="student" narrow>
      <QueryView query={lesson} empty={() => null}>
        {(l) => {
          const date = new Date(l.start);
          return (
            <>
              <header className="trk-done-head">
                <SuccessBurst />
                <h1 className="trh-h1">Вы записаны</h1>
                <p className="lead">Запись передана репетитору <b>{l.tutorName}</b>. Мы сообщим, когда он подтвердит урок.</p>
              </header>
              <Ticket
                weekday={date.toLocaleDateString('ru-RU', { weekday: 'long' })}
                day={String(date.getDate())}
                month={date.toLocaleDateString('ru-RU', { month: 'long', day: 'numeric' }).replace(/^\d+\s/, '')}
                time={timeLabel(l.start)}
                photo={l.tutorPhoto}
                title={l.tutorName}
                rows={[
                  ['Предмет', l.kind === 'intro' ? 'Бесплатное знакомство' : l.subject],
                  ['Длительность', minutes(l.durationMin)],
                  ['Когда', whenLabel(l.start)],
                  ['Стоимость', l.price ? `${rub(l.price)} · демо` : 'Бесплатно'],
                ]}
                status={<Status tone="wait" icon="clock">Ждёт подтверждения</Status>}
              />
              <div className="trk-actions trk-done-actions">
                <Button to="/me/lessons" size="lg" iconAfter="right">Мои уроки</Button>
                <Button to={`/me/chats/new?tutor=${id}`} variant="line" size="lg" icon="chat">Написать репетитору</Button>
              </div>
              <Section title="Что дальше">
                <Steps items={[
                  { title: 'Запись отправлена', text: l.payment === 'hold' ? 'Демо-оплата: сумма «заморожена», реальные деньги не списываются.' : 'Знакомство бесплатное, оплата не нужна.', state: 'done' },
                  { title: 'Репетитор подтверждает', text: l.confirmBy ? `Ответ ожидается до ${whenLabel(l.confirmBy)}. Если репетитор не ответит, запись отменится.` : 'Мы сообщим, как только репетитор ответит.', state: 'current' },
                  { title: 'Ссылка на урок', text: 'Она появится в карточке урока за 10 минут до начала.', state: 'todo' },
                ]} />
              </Section>
            </>
          );
        }}
      </QueryView>
    </AppLayout>
  );
}
