import type { ReactNode } from 'react';
import type { RequestResponse, RequestStatus, StudyRequest } from '../../api/types';
import { ago, count, fromRub, rub, whenLabel } from '../../lib/format';
import { Button, Card, Icon, Person, Status, StudentCard } from '../../ui';

export const REQUEST_STATUS: Record<RequestStatus, { tone: 'wait' | 'ok' | 'neutral'; icon: string; text: string }> = {
  open: { tone: 'wait', icon: 'clock', text: 'Ищем репетитора' },
  booked: { tone: 'ok', icon: 'check', text: 'Записались' },
  expired: { tone: 'neutral', icon: 'clock', text: 'Срок истёк' },
  closed: { tone: 'neutral', icon: 'x', text: 'Закрыта' },
};

/** Бюджет заявки словами: «от 1 000 ₽ до 2 500 ₽», «до 2 000 ₽». Без бюджета — пустая строка, и цену не показываем. */
export function budgetText(request: Pick<StudyRequest, 'budgetMin' | 'budgetMax'>) {
  const { budgetMin: min, budgetMax: max } = request;
  if (min && max) return `от ${rub(min)} до ${rub(max)}`;
  if (max) return `до ${rub(max)}`;
  if (min) return `от ${rub(min)}`;
  return '';
}

/**
 * Карточка заявки: круглый аватар и имя того, кто её создал, а под ним таблица из ячеек с тем, чего хочет ученик,
 * включая написанный им текст. Статус показываем только когда заявка уже не опубликована: про «Ищем репетитора» и так понятно.
 */
export function RequestCard({ request, actions, showStatus = true }: { request: StudyRequest; actions?: ReactNode; showStatus?: boolean; forTutor?: boolean }) {
  const s = REQUEST_STATUS[request.status];
  return (
    <Card as="article" className="trk-request">
      <div className="trk-request-head">
        <div className="g4"><h2>{request.subject}</h2><p>{request.goal} · {request.level.replaceAll(' ', ' ')}</p></div>
        {budgetText(request) && <strong className="trk-request-price">{budgetText(request)}</strong>}
      </div>
      <p className="trk-request-text">{request.description}</p>
      {request.schedule.length > 0 && <div className="trk-request-time"><span>Удобное время</span><strong>{request.schedule.join(', ')}</strong></div>}
      <StudentCard name={request.studentName} photo={request.studentPhoto} sub={`${ago(request.createdAt)} · ${count(request.responsesCount, 'отклик', 'отклика', 'откликов')}`} />
      {showStatus && request.status !== 'open' && <div><Status tone={s.tone} icon={s.icon}>{s.text}</Status></div>}
      {actions && <div className="trk-actions">{actions}</div>}
    </Card>
  );
}

/** Отклик репетитора на заявку: цена, сообщение и время, на которое можно записаться сразу. */
export function ResponseCard({ response, bookable, bookHref, chatHref }: { response: RequestResponse; bookable: boolean; bookHref: (start: string) => string; chatHref: string }) {
  return (
    <Card as="article" className="trk-request">
      <Person name={response.tutorName} photo={response.tutorPhoto} sub={response.tutorRating ? <span className="trk-response-rating">{String(response.tutorRating).replace('.', ',')}<Icon name="star" size={16} /></span> : 'Новый репетитор'} right={<b className="tn trk-request-price">{fromRub(response.price)}</b>} />
      <p className="trk-request-text">{response.message}</p>
      {response.status === 'accepted' && <Status tone="ok" icon="check">Вы записались к этому репетитору</Status>}
      {response.slots.length > 0 && bookable && (
        <div className="g8">
          <span className="muted sm">Репетитор предлагает время:</span>
          <div className="trk-actions">{response.slots.map((slot) => <Button key={slot} size="s" to={bookHref(slot)}>{whenLabel(slot)}</Button>)}</div>
        </div>
      )}
      <div className="trk-actions">
        <Button size="s" variant="line" to={`/teachers/${response.tutorId}/`}>Анкета</Button>
        <Button size="s" variant="line" icon="chat" to={chatHref}>Написать</Button>
      </div>
    </Card>
  );
}
