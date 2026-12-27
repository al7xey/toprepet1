import './request-panels.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation } from '../../api/hooks';
import type { RequestResponse, RequestStatus, StudyRequest } from '../../api/types';
import { useNow } from '../../lib/useNow';
import { choseReply } from '../../lib/journey';
import { ago, bookingWhenLabel, count, rub } from '../../lib/format';
import { Button, Card, FormError, Icon, Note, Person, Status, StudentCard } from '../../ui';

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
export function RequestCard({ request, actions, showStatus = true, own = false, forTutor = false }: { own?: boolean; request: StudyRequest; actions?: ReactNode; showStatus?: boolean; forTutor?: boolean }) {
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
      {(forTutor || own) && request.status==='open' && Number.isFinite(Date.parse(request.expiresAt)) && <p className="p-request-deadline muted sm">Отклики до <time dateTime={request.expiresAt}>{bookingWhenLabel(request.expiresAt)} МСК</time></p>}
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

export function ResponseCard({ response, requestStatus, canBook = true, onResponseChange, onRequestChange, onRefresh, refreshFailed, clearFailure }: {
  response: RequestResponse; requestStatus: RequestStatus; canBook?: boolean;
  onResponseChange: (value: RequestResponse) => void; onRequestChange: (value: StudyRequest) => void; onRefresh: () => void; refreshFailed: boolean; clearFailure: () => void;
}) {
  const navigate = useNavigate();
  const open = requestStatus === 'open';
  const canAccept = open || requestStatus === 'expired' || requestStatus === 'paused';
  const accepted = response.status === 'accepted';
  const now = useNow();
  const allExpired = response.slots.length > 0 && response.slots.every(slot => Date.parse(slot) <= now);
  const [needsCheck,setNeedsCheck]=useState(false);
  const denied=(error:unknown)=>error instanceof ApiError&&[401,403,404].includes(error.status);
  const existingChat=async()=> (await api.listConversations()).find(c=>c.tutorId===response.tutorId)??null;
  const reconcile=async()=>{
    // Only the owning student's current response and conversation list can
    // prove acceptance and identify the correct existing dialogue.
    const [request,replies]=await Promise.all([api.getRequest(response.requestId),api.listResponses(response.requestId)]);
    onRequestChange(request);
    const current=replies.find(r=>r.id===response.id);
    if(!current){onRefresh();throw new ApiError('Отклик недоступен',404)}
    onResponseChange(current);
    if(current.status!=='accepted')return null;
    const conversation=await existingChat();
    if(!conversation)throw new ApiError('Переписка пока недоступна',503);
    return conversation;
  };
  const chat = useMutation(async()=>{
    try {
      if(accepted){
        const conversation=await existingChat();
        if(conversation)return conversation;
      }
      return await api.acceptResponse(response.requestId,response.id);
    } catch(error) {
      if(denied(error)){onRefresh();throw error;}
      if(error instanceof ApiError&&error.status>0&&error.status<500){
        if(error.status===409)onRefresh();
        throw error;
      }
      let conversation;
      try{conversation=await reconcile();}
      catch(checkError){
        if(denied(checkError))onRefresh();
        else setNeedsCheck(true);
        throw error;
      }
      if(conversation)return conversation;
      throw error;
    }
  });
  const check=useMutation(async()=>{
    try{return await reconcile();}
    catch(error){if(denied(error))onRefresh();throw error;}
  });
  const enter=(conversationId:string)=>{
    // Preserve the consent-aware reply attribution when the accepted chat
    // was recovered by GET rather than the original acceptance response.
    choseReply(conversationId);
    void navigate(`/me/chats/${encodeURIComponent(conversationId)}`,{state:{from:`/me/requests/${encodeURIComponent(response.requestId)}`}});
  };
  const verifyAcceptance=async()=>{
    const conversation=await check.run();
    if(conversation!==undefined){setNeedsCheck(false);chat.reset();if(conversation)enter(conversation.id);}
  };
  const actions = useRef<HTMLDivElement>(null);
  const retryFocus = useRef<HTMLDivElement>(null);
  const actionError = chat.error ?? (refreshFailed
    ? 'Не удалось открыть переписку по этому отклику. Проверьте, доступна ли анкета репетитора.'
    : null);
  useEffect(() => {
    if (!actionError) return;
    const active = document.activeElement;
    if (active && active !== document.body && !actions.current?.contains(active)) return;
    retryFocus.current?.focus({ preventScroll: true });
    retryFocus.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [actionError]);
  const openChat = async () => {
    if(needsCheck||chat.pending||check.pending)return;
    clearFailure();
    const conversation = await chat.run();
    if (conversation) enter(conversation.id);
  };
  return (
    <Card as="article" className="trk-request p-response-card">
      <Person name={response.tutorName} photo={response.tutorPhoto} sub={response.tutorRating ? <span className="trk-response-rating">{String(response.tutorRating).replace('.', ',')}<Icon name="star" size={16} /></span> : undefined}
        right={<span className="p-response-price"><b className="tn trk-request-price">{rub(response.price)}</b><span>{offerDuration(response.price, response.durationMin)}</span></span>} />
      <p className="trk-request-text">{response.message}</p>
      {accepted && <Status tone="ok" icon="check">Отклик принят</Status>}
      {response.status==='declined' && <Status tone="neutral" icon="x">Отклик отклонен</Status>}
      {response.status==='closed' && <Status tone="neutral" icon="x">Отклик закрыт</Status>}
      {response.slots.length > 0 && open && (
        <div className="p-response-schedule">
          <span className="muted sm">{allExpired ? 'Предложенное время прошло (МСК):' : 'Предложенное время (МСК, без брони):'}</span>
          <ul className="p-response-slots">{response.slots.map((slot) => <li key={slot}>{accepted && canBook && !needsCheck && Date.parse(slot) > now
            ? <Button size="s" variant="line" to={`/book/${response.tutorId}?kind=regular&start=${encodeURIComponent(slot)}&request=${response.requestId}`}>{bookingWhenLabel(slot)}</Button>
            : <time dateTime={slot} className="p-response-time">{bookingWhenLabel(slot)}{!allExpired && Date.parse(slot) <= now ? ' · прошло' : ''}</time>}</li>)}</ul>
        </div>
      )}
      {needsCheck?<div ref={retryFocus} className="p-response-error" tabIndex={-1}>
        <Note tone="bad" action={<Button variant="line" size="s" loading={check.pending} onClick={()=>void verifyAcceptance()}>Проверить принятие</Button>}>
          Не удалось подтвердить принятие отклика. {check.error?'Повторите проверку.':'Проверим, открыта ли переписка.'}
        </Note>
      </div>:actionError && <div ref={retryFocus} className="p-response-error" tabIndex={-1}><FormError error={actionError} /></div>}
      <div ref={actions} className="trk-actions p-response-actions">
        {!needsCheck&&(accepted || (canAccept && response.status === 'sent')) && (
          <Button size="s" loading={chat.pending} onClick={openChat}>{accepted ? 'Открыть чат' : 'Принять и написать'}</Button>
        )}
        {open && accepted && canBook && !needsCheck && <Button size="s" variant="line" to={`/book/${encodeURIComponent(response.tutorId)}?kind=regular&request=${encodeURIComponent(response.requestId)}`}>{response.slots.length ? 'Выбрать другое время' : 'Выбрать время'}</Button>}
        <Button size="s" variant="line" to={`/teachers/${response.tutorId}/`} state={{back:`/me/requests/${encodeURIComponent(response.requestId)}`}}>Анкета</Button>
      </div>
    </Card>
  );
}
