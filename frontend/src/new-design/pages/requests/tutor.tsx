import '../../ui/plan-material.css';
import {useTutorViewState} from '../tutor/tutor-view-state';
import {SavedSearchPanel} from './saved-searches';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { RequestResponse, StudyRequest } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { bookingWhenLabel, rub } from '../../lib/format';
import { RESPONSE_MESSAGE_LIMIT, textLength } from '../../lib/request-limits';
import { usePolling } from '../../lib/usePolling';
import {useNow} from '../../lib/useNow';
import { Button, ConfirmDialog, EmptyState, FormError, LoadingList, Modal, Note, PageHeader, QueryView, SearchField, SlotPicker, Status, SuccessOverlay, Tabs, TextArea, TextField } from '../../ui';
import { budgetText, offerDuration, RequestCard } from './parts';

import { RemovableChoice } from '../../ui/removable-choice';
import './tutor-response.css';
import '../../ux-request-chat.css';

type Scope = 'feed' | 'mine';

/** Заявки учеников и мои отклики для репетитора. */
export default function TutorRequestsPage() {
  const now=useNow();
  const [params, setParams] = useSearchParams();
  const [requestQuery,setRequestQuery]=useTutorViewState('request-query');
  const [unanswered,setUnanswered]=useTutorViewState('request-unanswered');
  const unansweredOnly=unanswered==='yes';
  const setUnansweredOnly=(value:boolean)=>setUnanswered(value?'yes':'');
  const scope: Scope = params.get('view') === 'mine' ? 'mine' : 'feed';
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  // The route loading boundary may remount on a pathname change. Carry
  // the desired focus in the history state rather than relying on a ref alone.
  const restore = useRef<string | null>((location.state as { restoreRequest?: string } | null)?.restoreRequest ?? null);
  const [sent, setSent] = useState<'new'|'existing'|null>(null);
  const [responding, setResponding] = useState<StudyRequest | null>(null);
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const [retryingProfile, setRetryingProfile] = useState(false);
  const placement = useQuery('placement', () => api.getPlacement());
  const feed = useQuery('open-requests', () => api.listOpenRequests(null));
  const mine = useQuery('my-responses', () => api.listMyResponses());
  const feedRead = useRef(feed.loading), mineRead = useRef(mine.loading);
  useLayoutEffect(() => { feedRead.current = feed.loading; }, [feed.loading]);
  useLayoutEffect(() => { mineRead.current = mine.loading; }, [mine.loading]);
  const [unconfirmedFeed, setUnconfirmedFeed] = useState<typeof feed.data>();
  const [unconfirmedMine, setUnconfirmedMine] = useState<typeof mine.data>();
  if (feed.error && feed.data !== undefined && feed.data !== unconfirmedFeed) setUnconfirmedFeed(feed.data);
  if (!feed.loading && !feed.error && unconfirmedFeed !== undefined) setUnconfirmedFeed(undefined);
  if (mine.error && mine.data !== undefined && mine.data !== unconfirmedMine) setUnconfirmedMine(mine.data);
  if (!mine.loading && !mine.error && unconfirmedMine !== undefined) setUnconfirmedMine(undefined);
  const feedData = feed.error || (unconfirmedFeed !== undefined && feed.data === unconfirmedFeed) ? undefined : feed.data;
  const mineData = mine.error || (unconfirmedMine !== undefined && mine.data === unconfirmedMine) ? undefined : mine.data;
  const lastRefreshAt = useRef(-Infinity);
  const awaitingDecision = useRef(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const responseOpen = useRef(false), savedSearchOpen = useRef(false);
  const savedSearchChanged = useCallback((opened: boolean) => { savedSearchOpen.current = opened; }, []);
  const reloadFeed = () => {
    if (document.visibilityState !== 'visible' || feedRead.current || feed.loading) return;
    feedRead.current = true; lastRefreshAt.current = Date.now(); feed.reload();
  };
  const reloadMine = () => {
    if (document.visibilityState !== 'visible' || mineRead.current || mine.loading) return;
    mineRead.current = true; lastRefreshAt.current = Date.now(); mine.reload();
  };
  const reloadBoth = () => {
    if (document.visibilityState !== 'visible' || feedRead.current || mineRead.current || feed.loading || mine.loading) return;
    awaitingDecision.current = false; setRefreshRequired(false);
    reloadFeed(); reloadMine();
  };
  const reconcileDecision = () => {
    // Do not read in a background tab after an offer's outcome is returned.
    awaitingDecision.current = true; setRefreshRequired(true); reloadBoth();
  };
  usePolling(() => {
    // Keep an open response, its deep link, delivery recovery and the saved
    // search form completely stable. A refresh is read-only and visible-only.
    if (id || responding || sent || responseOpen.current || savedSearchOpen.current || feedRead.current || mineRead.current || feed.loading || mine.loading) return;
    if (awaitingDecision.current) { reloadBoth(); return; }
    if (Date.now() - lastRefreshAt.current < 1000) return;
    // An error should remain visible until deliberate Retry, but the other
    // independently readable list can still follow current server state.
    if(!placement.loading && !placement.error) placement.reload();
    if(!profile.loading && !profile.error) profile.reload();
    if (!feed.error && !mine.error) reloadBoth();
    else if (!feed.error) reloadFeed();
    else if (!mine.error) reloadMine();
  }, 60_000);
  const feedView = { ...feed, data: feedData, reload: reloadFeed };
  const mineView = { ...mine, data: mineData, reload: reloadMine };
  const answered = new Set((mineData ?? []).map((x) => x.requestId));
  // A stale success cannot authorize a new offer while the profile check has
  // failed or is still running. Only a fresh confirmed profile grants access.
  const profileConfirmed = !profile.loading && !profile.error && profile.data !== undefined;
  const published = profileConfirmed && profile.data?.status === 'published';
  const pro = placement.data?.pro;
  const accessUntil=pro?.tier==='paid'?pro.paidUntil:pro?.tier==='trial'?pro.trialUntil:undefined;
  const accessExpired=pro?.tier!==undefined&&pro.tier!=='free'&&(!accessUntil||!Number.isFinite(Date.parse(accessUntil))||Date.parse(accessUntil)<=now);
  const accepting = pro ? pro.visibility !== 'closed' : placement.data?.visible;
  const proHref = '/account/subscription?product=pro&from=requests' + (params.get('digest') === 'latest' ? '&digest=latest' : '');
  const showPro = published && !placement.loading && !placement.error && accepting && pro?.tier === 'free';
  const canRespond = published && !refreshRequired && feedData !== undefined && !feed.loading && !feed.error && !placement.loading && !placement.error && !!accepting && pro?.tier !== 'free' && mineData !== undefined && !mine.loading && !mine.error;
  const target = id && !feed.loading && !feed.error ? feed.data?.find((r) => r.id === id) : undefined;
  const available=(r:StudyRequest)=>r.status==='open'&&Date.parse(r.expiresAt)>now;
  const unavailable = Boolean(id && feed.data && !feed.loading && !feed.error && (!target || !available(target)));
  const targetAnswered = Boolean(target && (target.respondedByMe || answered.has(target.id)));
  const selected = responding ?? (target && available(target) && canRespond && !targetAnswered ? target : null);
  const linkedCard = useRef<string|null>(null);
  useEffect(()=>{
    if(!id){ linkedCard.current=null; return; }
    if(!target || selected || linkedCard.current===id || feed.loading || mine.loading || placement.loading || profile.loading) return;
    const frame=requestAnimationFrame(()=>{
      const row=Array.from(rows.current?.children ?? []).find(el=>el.getAttribute('data-request-row')===id);
      if(row instanceof HTMLElement){linkedCard.current=id;row.focus({preventScroll:true});row.scrollIntoView({block:'center',behavior:'instant'});}
    });
    return ()=>cancelAnimationFrame(frame);
  },[id,target,selected,feed.loading,mine.loading,placement.loading,profile.loading]);
  const currentScope = id ? 'feed' : scope;
  const setScope = (next: Scope) => {
    const query = new URLSearchParams(params);
    if (next === 'mine') query.set('view', next);
    else query.delete('view');
    if (id) void navigate({ pathname: '/tutor/requests', search: query.toString() }, { replace: true });
    else setParams(query, { replace: true });
  };

  useEffect(() => {
    if (id || responding || restore.current === null) return;
    if (restore.current && (feed.loading || mine.loading || profile.loading || placement.loading)) return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(rows.current?.children ?? []).find((item) => item.getAttribute('data-request-row') === restore.current);
      restore.current = null;
      const button = row?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      const element = button ?? heading.current;
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [id, responding, feed.loading, mine.loading, profile.loading, placement.loading]);

  const leaveLinkedRequest = (restoreId?: string) => {
    if (!id) return;
    restore.current = restoreId ?? null;
    void navigate('/tutor/requests', { replace: true, state: restoreId === undefined ? undefined : { restoreRequest: restoreId } });
  };
  const beginResponse = (request: StudyRequest) => {
    if (!canRespond || accessExpired || request.status!=='open' || Date.parse(request.expiresAt)<=Date.now() || feedRead.current || mineRead.current || awaitingDecision.current || responseOpen.current) return;
    responseOpen.current = true; setResponding(request);
  };
  const dismiss = (uncertain = false) => {
    responseOpen.current = false;
    // A separate draft-confirmation dialog can release its focus lock after
    // this modal unmounts. Return focus to the actual request once both close.
    if (!id) restore.current = selected?.id ?? '';
    setResponding(null);
    leaveLinkedRequest(selected?.id ?? '');
    if (uncertain) reconcileDecision();
  };

  return (
    <AppLayout role="tutor">
      <PageHeader title="Заявки" titleRef={heading} />
      <Tabs<Scope> items={[{ value: 'feed', label: 'Новые заявки' }, { value: 'mine', label: 'Мои отклики', count: mineData?.length }]} value={currentScope} onChange={setScope} />
      {currentScope === 'feed' && (profile.loading&&profile.data || placement.loading&&placement.data) && !retryingProfile && <output className="muted sm">Проверяем доступ к откликам…</output>}
      {currentScope === 'feed' && (profile.error || (retryingProfile && profile.loading)) && <Note tone={profile.error ? 'bad' : 'info'}
        action={<Button size="s" variant="line" loading={profile.loading} onClick={() => { setRetryingProfile(true); profile.reload(); }}>Повторить</Button>}>
        {profile.loading ? 'Проверяем анкету…' : 'Не удалось проверить анкету. Отклики недоступны.'}
      </Note>}
      {currentScope === 'feed' && profileConfirmed && !published && <Note tone="info" icon="edit" action={<Button size="s" to="/tutor/profile/edit">Заполнить анкету</Button>}>Откликаться можно после публикации анкеты.</Note>}
      {currentScope === 'feed' && published && placement.data && !accepting && <Note tone="info" icon="info" action={<Button size="s" to="/tutor/finance">Размещение</Button>}>Откройте набор, чтобы отправлять отклики.</Note>}
      {currentScope === 'feed' && showPro && <aside className="p-tutor-plan-context plan-surface plan-surface--pro" aria-label="Отклики с Pro">
        <div><h2 className="trk-cardtitle">Отклики с Pro</h2><p>С Pro вы можете предложить ученику свою цену и время занятия.</p></div>
        {pro.salesOpen===false ? <p>Новые подключения приостановлены.</p> : <Button size="s" variant="line" to={proHref}>Перейти к Pro</Button>}
      </aside>}
      {currentScope==='feed'&&published&&accessExpired&&!placement.loading&&!placement.error&&<Note tone="plain" action={<Button variant="line" size="s" onClick={placement.reload}>Проверить доступ</Button>}>Период Pro закончился. Проверьте текущий доступ, прежде чем отправлять отклик.</Note>}
      {currentScope === 'feed' && published && placement.error && <Note tone="info" icon="info" action={<Button size="s" onClick={placement.reload}>Повторить</Button>}>Не удалось проверить видимость анкеты.</Note>}
      {published && mine.error && currentScope === 'feed' && <Note tone="info" action={<Button size="s" onClick={reloadMine}>Повторить</Button>}>Не удалось проверить ваши отклики.</Note>}
      {unavailable && <Note tone="info" action={<Button size="s" onClick={() => leaveLinkedRequest('')}>К новым заявкам</Button>}>Эта заявка больше не доступна для отклика.</Note>}
      {targetAnswered && <Note tone="plain" icon="check">На эту заявку вы уже откликнулись.</Note>}
      {pro && api.savedRequestSearches && !id && currentScope==='feed' && <SavedSearchPanel fromDigest={params.get('digest')==='latest'} onOpenChange={savedSearchChanged} />}
      {currentScope === 'feed' ? (
        <>
          <QueryView query={feedView} loading={<LoadingList rows={3} height={200} />} empty={(list) => (list.length ? null : <EmptyState icon="list" title="Новых заявок нет" text="Здесь появляются заявки по вашим предметам и заявки с другим предметом. Загляните позже." />)}>
            {(list) => {
              const needAnswer=(r:StudyRequest)=>!(r.respondedByMe || answered.has(r.id));
              const query=requestQuery.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
              const matches=id ? list : list.filter(r=>(!unansweredOnly||needAnswer(r)) && (!query || [r.subject,r.goal,r.level,r.description].join(' ').toLocaleLowerCase('ru').replaceAll('ё','е').includes(query)));
              const showSearch=!id&&(list.length>4 || !!query || unansweredOnly);
              return <>
                {showSearch && <div className="p-tutor-request-tools">
                  <SearchField value={requestQuery} onChange={setRequestQuery} label="Поиск заявок" placeholder="Предмет или цель" />
                  <div className="p-tutor-request-summary"><output className="muted sm">Найдено: {matches.length} из {list.length}</output><Button size="s" variant="line" aria-pressed={unansweredOnly} onClick={()=>setUnansweredOnly(!unansweredOnly)}>Без отклика</Button></div>
                </div>}
                {showSearch && !matches.length && <EmptyState icon="search" title="Заявки не найдены" text="Попробуйте изменить поиск или показать все заявки." actions={<Button variant="line" onClick={()=>{setRequestQuery('');setUnansweredOnly(false);}}>Ко всем заявкам</Button>}/>}
                <div className="trk-list p-tutor-request-feed" ref={rows}>
                {matches.map((r) => (
                  <div key={r.id} data-request-row={r.id} tabIndex={id===r.id ? -1 : undefined}>
                    <RequestCard request={r} forTutor showStatus={false} actions={r.respondedByMe || answered.has(r.id)
                      ? <Status tone="ok" icon="check">Вы откликнулись</Status>
                      : showPro && available(r) && pro.salesOpen !== false
                      ? <Button size="s" variant="line" to={proHref}>Условия Pro для отклика</Button>
                      : <Button size="s" onClick={() => beginResponse(r)} disabled={!canRespond||accessExpired||!available(r)}>{available(r)?'Откликнуться':'Срок истек'}</Button>} />
                  </div>
                ))}
              </div>
              </>;
            }}
          </QueryView>
        </>
      ) : (
        <QueryView query={mineView} loading={<LoadingList rows={2} height={200} />} empty={(list) => (list.length ? null : <EmptyState icon="send" title="Откликов пока нет" text="Откликнитесь на подходящую заявку, и она появится здесь." actions={<Button onClick={() => setScope('feed')}>К заявкам</Button>} />)}>
          {(list) => (
            <div className="trk-list">
              {list.map((x) => (
                <RequestCard key={x.id} request={x.request} forTutor actions={<SentOffer response={x} />} />
              ))}
            </div>
          )}
        </QueryView>
      )}
      {selected && profile.data && <RespondModal key={selected.id} request={selected} tutorSlug={profile.data.slug} durations={profile.data.durations?.length ? profile.data.durations : [60]} defaultPrice={profile.data.price} accessUntil={accessUntil} onClose={dismiss} onDone={existing => { responseOpen.current=true; setResponding(null); leaveLinkedRequest(); setSent(existing ? 'existing' : 'new'); }} />}
      {sent && <SuccessOverlay title={sent==='existing'?'Отклик уже отправлен':'Отклик отправлен'} text={sent==='new'?'Ученик увидит его в заявке':'Предложение доступно в ваших откликах'} delay={1300} onDone={() => { responseOpen.current=false; setSent(null); reconcileDecision(); }} />}
    </AppLayout>
  );
}

const OFFER_STATES = {
  accepted: 'Ученик принял отклик', declined: 'Отклик отклонён', closed: 'Отклик закрыт', sent: 'Отклик отправлен',
} satisfies Record<RequestResponse['status'], string>;

function SentOffer({ response }: { response: RequestResponse }) {
  const now=useNow();
  return <div className="p-sent-offer">
    <strong>{OFFER_STATES[response.status]}</strong>
    <span>{rub(response.price)} {offerDuration(response.price, response.durationMin)}</span>
    <details>
      <summary>Ваше предложение</summary>
      <div><p>{response.message}</p>
        {response.slots.length > 0 && <ul aria-label="Предложенное время (МСК)">{response.slots.map((slot) => <li key={slot}>{bookingWhenLabel(slot)} МСК{Date.parse(slot)<=now?' · время прошло':''}</li>)}</ul>}
      </div>
    </details>
  </div>;
}

function RespondModal({ request, tutorSlug, durations, defaultPrice, accessUntil, onClose, onDone }: { request: StudyRequest; tutorSlug: string; durations: number[]; defaultPrice: number; accessUntil?:string|null; onClose: (uncertain?:boolean) => void; onDone: (existing:boolean) => void }) {
  const now=useNow();
  const expired=!Number.isFinite(Date.parse(request.expiresAt))||Date.parse(request.expiresAt)<=now;
  const accessExpired=accessUntil!==undefined&&(!accessUntil||!Number.isFinite(Date.parse(accessUntil))||Date.parse(accessUntil)<=now);
  const budget = budgetText(request);
  const task = request.description.trim();
  const longTask = task.length > 180 || task.split('\n').length > 3;
  const taskId = useId();
  const [taskExpanded, setTaskExpanded] = useState(false);
  const requiredDuration = request.strictBudget ? request.budgetDurationMin : undefined;
  const offeredDurations = requiredDuration ? durations.filter(value => value === requiredDuration) : durations;
  const durationUnavailable = offeredDurations.length === 0;
  const initialDuration = request.budgetDurationMin && durations.includes(request.budgetDurationMin) ? request.budgetDurationMin : durations.includes(60) ? 60 : durations[0];
  const initialPrice = Math.round((defaultPrice || 1500) * initialDuration / 60);
  const [durationMin, setDuration] = useState(initialDuration);
  const [price, setPrice] = useState(initialPrice);
  const [confirmClose,setConfirmClose] = useState(false);
  const [message, setMessage] = useState('');
  const [slots, setSlots] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [removedByDuration,setRemovedByDuration]=useState(false);
  const [error, setError] = useState<{ price?: string; message?: string }>({});
  const timeLabel = useRef<HTMLElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  const errorRegion = useRef<HTMLDivElement>(null);
  const submitButton = useRef<HTMLDivElement>(null);
  const from = useState(() => new Date().toISOString())[0];
  const mySlots = useQuery(durationUnavailable ? null : `my-slots-${tutorSlug}-${durationMin}`, () => api.getTutorSlots(tutorSlug, from, 14, durationMin));
  const pendingAvailability = mySlots.loading;
  const emptyAvailability = !pendingAvailability && !mySlots.data?.some((slot) => slot.available);
  const reloadAvailability = () => {
    timeLabel.current?.focus({ preventScroll: true });
    mySlots.reload();
  };
  type Delivery = 'sent'|'existing'|'not-sent'|'not-sent-retry'|'unknown';
  const [delivery,setDelivery] = useState<Delivery|null>(null);
  const checkDelivery = async ():Promise<Delivery> => {
    try {
      const responses = await api.listMyResponses();
      return responses.some(response => response.requestId === request.id && response.tutorId === tutorSlug) ? 'existing' : 'not-sent';
    } catch { return 'unknown'; }
  };
  const check = useMutation(checkDelivery);
  const send = useMutation(async (input: { price: number; message: string; slots: string[] }):Promise<Delivery> => {
    try {
      const response = await api.respondToRequest(request.id, { ...input, durationMin });
      if(response.requestId === request.id && response.tutorId === tutorSlug) return 'sent';
    } catch (error) {
      // Validation and access denials are definitive; a lost reply or an
      // already-existing proposal is reconciled with read-only own responses.
      if(error instanceof ApiError && error.status > 0 && error.status < 500 && error.status !== 409) throw error;
    }
    const checked = await checkDelivery();
    return checked === 'not-sent' ? 'not-sent-retry' : checked;
  });
  const locked = send.pending || check.pending || delivery === 'unknown';
  const unavailableSelection=slots.some(s=>!Number.isFinite(Date.parse(s))||Date.parse(s)<=now) || Boolean(slots.length&&mySlots.error);
  const settle = (result:Delivery|undefined) => {
    if(!result)return;
    if(result==='sent'||result==='existing') { onDone(result==='existing'); return; }
    setDelivery(result);
  };

  const focusInvalid = useRef(false);
  useEffect(() => {
    if (!focusInvalid.current) return;
    focusInvalid.current = false;
    const field = fields.current?.querySelector<HTMLElement>('[aria-invalid=true]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [error]);
  useEffect(() => {
    if (!send.error && delivery !== 'not-sent-retry' && delivery !== 'unknown') return;
    const active = document.activeElement;
    if (active && active !== document.body && !submitButton.current?.contains(active)) return;
    errorRegion.current?.focus({ preventScroll: true });
    submitButton.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [send.error, delivery]);
  const count = textLength(message);
  const dirty = Boolean(message.trim() || slots.length || price !== initialPrice || durationMin !== initialDuration);
  const requestClose = () => {
    if (send.pending || check.pending) return;
    if (dirty || delivery==='unknown') setConfirmClose(true);
    else onClose(false);
  };
  const submit = async () => {
    if (locked || expired || accessExpired || (accessUntil!==undefined&&(!accessUntil||Date.parse(accessUntil)<=Date.now())) || Date.parse(request.expiresAt)<=Date.now() || unavailableSelection || slots.some(s=>Date.parse(s)<=Date.now()) || durationUnavailable || (requiredDuration && durationMin !== requiredDuration)) return;
    const found: { price?: string; message?: string } = {};
    if (!Number.isInteger(price) || price < 300) found.price = 'Цена от 300 ₽ за урок';
    if (!message.trim()) found.message = 'Напишите ученику сообщение';
    else if (count > RESPONSE_MESSAGE_LIMIT) found.message = `Сократите сообщение до ${RESPONSE_MESSAGE_LIMIT} символов`;
    if (request.strictBudget && request.budgetMax && price > request.budgetMax) found.price = 'Предложите цену в пределах бюджета';
    focusInvalid.current = Boolean(found.price || found.message);
    setError(found);
    if (focusInvalid.current) return;
    setDelivery(null);
    settle(await send.run({ price, message: message.trim(), slots }));
  };
  return (
    <>
    <Modal open className="p-tutor-response" dismissible={!send.pending && !check.pending} onClose={requestClose} width={640} title="Отклик на заявку" formActions={{
      primary: <div ref={submitButton} className="p-tutor-response-submit">
        {expired?<p className="p-tutor-response-blocked" aria-live="polite">Срок отклика истек. Сообщение не отправится.</p>:accessExpired?<p className="p-tutor-response-blocked" aria-live="polite">Период Pro закончился. Скопируйте сообщение перед закрытием, чтобы проверить доступ и продолжить.</p>:unavailableSelection?<p className="p-tutor-response-blocked">Проверьте выбранное время.</p>:null}
        {(send.error || delivery === 'not-sent-retry' || delivery === 'unknown') && <div className="p-tutor-response-error" ref={errorRegion} tabIndex={-1}>
          <FormError error={send.error || (delivery === 'not-sent-retry' ? 'Не удалось завершить отправку отклика. Отклик не найден, можно повторить отправку.' : delivery === 'unknown' ? 'Не удалось подтвердить отправку. Сначала проверьте отклик.' : undefined)} />
        </div>}
        {delivery === 'unknown' ? <Button loading={check.pending} onClick={async()=>settle(await check.run())}>Проверить отправку</Button> : <>
          {delivery === 'not-sent' && <output className="muted sm">Отклик не найден. Можно отправить снова.</output>}
          <Button onClick={submit} disabled={durationUnavailable||expired||accessExpired||unavailableSelection} loading={send.pending}>{send.error || delivery === 'not-sent-retry' ? 'Повторить отправку' : 'Отправить'}</Button>
        </>}
      </div>,
    }}>
      <fieldset ref={fields} className="p-tutor-response-fields" aria-label="Данные отклика" disabled={locked}>
        <div className="p-tutor-response-context">
          <div className="p-tutor-response-summary">
            <div className="p-tutor-response-subject">
              <b>{request.subject}</b>
              <span>{[request.goal, request.level].filter(Boolean).join(' · ')}</span>
            </div>
            {budget && <span className="p-tutor-response-budget">Бюджет ученика за урок: <b>{budget}</b></span>}
          </div>
          {task && <div className="p-tutor-response-task">
            {longTask && <Button variant="line" size="s" aria-expanded={taskExpanded} aria-controls={taskId} onClick={() => setTaskExpanded((open) => !open)}>
              {taskExpanded ? 'Свернуть задачу' : 'Задача ученика'}
            </Button>}
            <p id={taskId} hidden={longTask && !taskExpanded}>{task}</p>
          </div>}
        </div>
        {durationUnavailable ? <Note tone="plain" action={<Button variant="line" to="/tutor/profile/edit">Изменить анкету</Button>}>В вашей анкете нет уроков по {requiredDuration} мин. Измените длительность в анкете, чтобы откликнуться.</Note> : <>
        <div className="p-tutor-response-price">
          {offeredDurations.length > 1 && <fieldset className="trk-actions p-response-durations"><legend className="label">Длительность урока</legend>{offeredDurations.map(value => <Button key={value} size="s" aria-pressed={value === durationMin}
            variant="line" onClick={() => {
              if (value === durationMin) return;
              setPrice(price>0?Math.round(price*value/durationMin):0);
              setRemovedByDuration(slots.length>0);
              setDuration(value);
              setPicked(null);
              setSlots([]);
              setError({});
            }}>{value} мин</Button>)}</fieldset>}
          <TextField label="Ваша цена за урок, ₽" labelAction={offeredDurations.length === 1 ? <span className="p-response-duration">{offeredDurations[0]} мин</span> : undefined} type="number" inputMode="numeric" min={300} step={50} value={price || ''} onChange={(e) => { setPrice(Number(e.target.value)); setError((c) => ({ ...c, price: undefined })); send.reset(); }} error={error.price} />
          <p className="p-tutor-response-payment muted sm">{api.mode==='mock' ? 'Учебный отклик: только в этом браузере.' : 'Ученик платит вам напрямую.'}</p>
        </div>
        <div className="p-tutor-response-message">
          <TextArea label="Сообщение ученику" rows={2} placeholder="Расскажите, как поможете" labelAction={(count>0 || error.message) ? <span className={`p-tutor-response-count sm ${count > RESPONSE_MESSAGE_LIMIT ? 'over' : 'muted'}`}>{count} из {RESPONSE_MESSAGE_LIMIT} символов</span> : undefined} value={message} onChange={(e) => { setMessage(e.target.value); setError((c) => ({ ...c, message: undefined })); send.reset(); }} error={error.message} hint="Без телефонов и ссылок." />
        </div>
        <div className="p-tutor-response-calendar">
          {removedByDuration&&<p className="muted sm">Длительность изменилась. Выберите время заново, если хотите предложить его ученику.</p>}
          {unavailableSelection&&<Note tone="plain" action={<Button variant="line" size="s" onClick={()=>{setSlots([]);setPicked(null);}}>Убрать время</Button>}>Часть выбранного времени уже прошла или не подтверждена. Уберите время или загрузите расписание заново.</Note>}
          <div className="p-tutor-response-label">
            <b className="label" ref={timeLabel} tabIndex={-1}>Свободное время <span className="muted sm">(необязательно)</span></b>
            {slots.length>0 && <span className="p-tutor-response-count sm muted">{slots.length} из 6</span>}
          </div>
          {!!request.schedule.length && <span className="p-tutor-response-preference muted sm">Удобно ученику: {request.schedule.join(', ')}</span>}
          {mySlots.error ? <Note tone="bad" action={<Button variant="line" size="s" onClick={reloadAvailability}>Повторить загрузку времени</Button>}>Не удалось загрузить ваше расписание. Можно отправить отклик без времени.</Note>
            : emptyAvailability ? <Note tone="plain" icon="cal">Свободных окон на ближайшие дни нет. Можно отправить отклик без времени.</Note>
              : <SlotPicker slots={mySlots.data ?? []} value={picked} values={slots} onChange={(start) => { setRemovedByDuration(false); if (slots.length < 6 || slots.includes(start)) setPicked(start); setSlots((list) => (list.includes(start) ? list.filter((x) => x !== start) : list.length >= 6 ? list : [...list, start])); }} days={14} loading={pendingAvailability} />}
          {slots.length > 0 && <ul className="trk-chosen" aria-label="Выбранное время">{slots.map((s) => <li key={s}><RemovableChoice className="trk-chosen-chip" label={bookingWhenLabel(s)} removeLabel={`Убрать ${bookingWhenLabel(s)}`} onRemove={() => setSlots(current => current.filter(x => x !== s))} /></li>)}</ul>}
        </div>
        </>}
      </fieldset>
    </Modal>
    <ConfirmDialog open={confirmClose} onClose={()=>setConfirmClose(false)} title="Закрыть отклик?"
      text={delivery==='unknown' ? 'Отправка еще не подтверждена. При закрытии обновим ваши отклики; введенные данные не сохранятся.' : 'Введенные данные не сохранятся. Можно продолжить заполнение отклика.'}
      confirmLabel="Закрыть без сохранения" onConfirm={()=>{setConfirmClose(false);onClose(delivery==='unknown');}} />
    </>
  );
}
