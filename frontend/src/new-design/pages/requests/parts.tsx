import { useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import type { RequestResponse, RequestStatus, StudyRequest } from '../../api/types';
import { useNow } from '../../lib/useNow';
import { ago, bookingWhenLabel, count, rub } from '../../lib/format';
import { Button, Card, FormError, Icon, Person, Status, StudentCard } from '../../ui';

export const REQUEST_STATUS: Record<RequestStatus, { tone: 'wait' | 'ok' | 'neutral'; icon: string; text: string }> = {
  open: { tone: 'wait', icon: 'clock', text: 'Ищем репетитора' },
  booked: { tone: 'ok', icon: 'check', text: 'Записались' },
  paused: { tone: 'neutral', icon: 'clock', text: 'Приостановлена' },
  expired: { tone: 'neutral', icon: 'clock', text: 'Срок истёк' },
  closed: { tone: 'neutral', icon: 'x', text: 'Закрыта' },
};

/** Бюджет заявки словами: «от 1 000 ₽ до 2 500 ₽», «до 2 000 ₽». Без бюджета — пустая строка, и цену не показываем. */
export function budgetText(request: Pick<StudyRequest, 'budgetMin' | 'budgetMax' | 'strictBudget' | 'budgetDurationMin'>) {
  const { budgetMin: min, budgetMax: max } = request;
  const duration = request.budgetDurationMin ? ` за ${request.budgetDurationMin} мин` : request.strictBudget ? ' · длительность не указана' : '';
  if (request.strictBudget && max) return `строго до ${rub(max)}` + duration;
  if (min && max) return `от ${rub(min)} до ${rub(max)}` + duration;
  if (max) return `до ${rub(max)}` + duration;
  if (min) return `от ${rub(min)}` + duration;
  return '';
}

/**
 * Карточка заявки: круглый аватар и имя того, кто её создал, а под ним таблица из ячеек с тем, чего хочет ученик,
 * включая написанный им текст. Статус показываем только когда заявка уже не опубликована: про «Ищем репетитора» и так понятно.
 */
export function RequestCard({ request, actions, showStatus = true, own = false }: { own?: boolean; request: StudyRequest; actions?: ReactNode; showStatus?: boolean; forTutor?: boolean }) {
  const s = REQUEST_STATUS[request.status];
  const budget = budgetText(request);
  const activity = `${ago(request.createdAt)} · ${count(request.responsesCount, 'отклик', 'отклика', 'откликов')}`;
  return (
    <Card as="article" className="trk-request">
      <div className="trk-request-head">
        <div className="g4"><h2>{request.subject}</h2><p>{[request.goal, request.level].filter(Boolean).join(' · ')}</p></div>
        {budget && <div className="trk-request-budget"><span className="muted sm">Бюджет за урок</span><strong className="trk-request-price tn">{budget}</strong></div>}
      </div>
      {own && <p className="muted sm">{activity}</p>}
      {request.description && <p className="trk-request-text">{request.description}</p>}
      {request.schedule.length > 0 && <div className="trk-request-time"><span>Удобное время</span><strong>{request.schedule.join(', ')}</strong></div>}
      {!own && <StudentCard name={request.studentName} photo={request.studentPhoto} sub={activity} />}
      {showStatus && request.status !== 'open' && <div><Status tone={s.tone} icon={s.icon}>{s.text}</Status></div>}
      {actions && <div className="trk-actions">{actions}</div>}
    </Card>
  );
}

/** Принимаем только отклик: собеседники сами решат, договариваться ли об уроке. */
export function offerDuration(amount: number, duration?: number) {
  if (!duration) return 'длительность не указана';
  return `за ${duration} мин` + (duration === 60 ? '' : ` · ${rub(Math.round(amount * 60 / duration))}/ч`);
}

export function ResponseCard({ response, requestStatus, canBook = true }: { response: RequestResponse; requestStatus: RequestStatus; canBook?: boolean }) {
  const navigate = useNavigate();
  const open = requestStatus === 'open';
  const canAccept = open || requestStatus === 'expired' || requestStatus === 'paused';
  const accepted = response.status === 'accepted';
  const now = useNow();
  const allExpired = response.slots.length > 0 && response.slots.every(slot => Date.parse(slot) <= now);
  const chat = useMutation(() => api.acceptResponse(response.requestId, response.id));
  const actions = useRef<HTMLDivElement>(null);
  const retryFocus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!chat.error) return;
    const active = document.activeElement;
    if (active && active !== document.body && !actions.current?.contains(active)) return;
    retryFocus.current?.focus({ preventScroll: true });
    retryFocus.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [chat.error]);
  const openChat = async () => {
    const conversation = await chat.run();
    if (conversation) void navigate(`/me/chats/${conversation.id}`);
  };
  return (
    <Card as="article" className="trk-request p-response-card">
      <Person name={response.tutorName} photo={response.tutorPhoto} sub={response.tutorRating ? <span className="trk-response-rating">{String(response.tutorRating).replace('.', ',')}<Icon name="star" size={16} /></span> : undefined}
        right={<span className="p-response-price"><b className="tn trk-request-price">{rub(response.price)}</b><span>{offerDuration(response.price, response.durationMin)}</span></span>} />
      <p className="trk-request-text">{response.message}</p>
      {accepted && <Status tone="ok" icon="check">Отклик принят</Status>}
      {response.slots.length > 0 && open && (
        <div className="p-response-schedule">
          <span className="muted sm">{allExpired ? 'Предложенное время прошло (МСК):' : 'Предложенное время (МСК, без брони):'}</span>
          <ul className="p-response-slots">{response.slots.map((slot) => <li key={slot}>{accepted && canBook && Date.parse(slot) > now
            ? <Button size="s" variant="line" to={`/book/${response.tutorId}?kind=regular&start=${encodeURIComponent(slot)}&request=${response.requestId}`}>{bookingWhenLabel(slot)}</Button>
            : <time dateTime={slot} className="p-response-time">{bookingWhenLabel(slot)}{!allExpired && Date.parse(slot) <= now ? ' · прошло' : ''}</time>}</li>)}</ul>
        </div>
      )}
      {chat.error && <div ref={retryFocus} className="p-response-error" tabIndex={-1}><FormError error={chat.error} /></div>}
      <div ref={actions} className="trk-actions p-response-actions">
        {(accepted || (canAccept && response.status === 'sent')) && (
          <Button size="s" loading={chat.pending} onClick={openChat}>{accepted ? 'Открыть чат' : 'Принять и написать'}</Button>
        )}
        {open && accepted && canBook && (allExpired || !response.slots.length) && <Button size="s" variant="line" to={`/book/${encodeURIComponent(response.tutorId)}?kind=regular&request=${encodeURIComponent(response.requestId)}`}>{allExpired ? 'Выбрать другое время' : 'Выбрать время'}</Button>}
        <Button size="s" variant="line" to={`/teachers/${response.tutorId}/`}>Анкета</Button>
      </div>
    </Card>
  );
}
