import { useEffect,useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { LessonStatus, StudyRequest } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, FormError, LoadingList, MissingRecord, Modal, Note, PageHeader, QueryView, Section, useToast } from '../../ui';
import { RequestCard, ResponseCard, budgetText } from './parts';

import {requestBackPath} from '../../lib/student-list-filters';
import {StudentWindow} from '../student/list-window';
import {usePolling} from '../../lib/usePolling';
import './detail.css';

const bookingNotices: Record<LessonStatus, string> = {
  pending:'Репетитор ещё не подтвердил запись по этой заявке.',
  confirmed:'Вы записались по этой заявке.', completed:'Занятие по этой заявке состоялось.',
  cancelled:'Занятие по этой заявке отменено.', declined:'Репетитор отклонил запись по этой заявке.',
  expired:'Срок подтверждения записи истек.', disputed:'По занятию открыто обращение.',
  no_show_student:'В записи отмечен пропуск занятия учеником.', no_show_tutor:'В записи отмечен пропуск занятия репетитором.',
};
/** Ученик сам решает, с кем из откликнувшихся начать общение. */
export default function RequestDetailPage() {
  const { id = '' } = useParams();
  const request = useQuery(`request-${id}`, () => api.getRequest(id));
  const responses = useQuery(`responses-${id}`, () => api.listResponses(id));
  const { state } = useLocation();
  const title = useRef<HTMLHeadingElement>(null);
  const back = typeof state?.from === 'string' && /^\/me\/notifications\/?$/.test(state.from)
    ? { to: '/me/notifications', label: 'Уведомления' }
    : { to: requestBackPath(request.data?.status,state?.from), label: 'Мои заявки' };
  const [failedSnapshot,setFailedSnapshot]=useState<StudyRequest|undefined>();
  if(request.error&&request.data&&failedSnapshot!==request.data)setFailedSnapshot(request.data);
  if(!request.loading&&!request.error&&failedSnapshot!==undefined)setFailedSnapshot(undefined);
  const verified=request.error||(failedSnapshot!==undefined&&failedSnapshot===request.data)?undefined:request.data;
  const busy=useRef(request.loading||responses.loading);
  useEffect(()=>{busy.current=request.loading||responses.loading},[request.loading,responses.loading]);
  const unavailable = request.status === 401 || request.status === 403 || request.status === 404;
  const refresh = () => { request.reload(); responses.reload(); };
  usePolling(()=>{
    if(!verified||request.error||responses.error||busy.current||document.querySelector('[role=dialog]')||
      document.activeElement?.closest('.p-request-detail,.note'))return;
    busy.current=true;refresh();
  },60_000);
  const reload = () => {
    title.current?.focus({ preventScroll: true });
    refresh();
  };
  return (
    <AppLayout role="student">
      {unavailable ? (
        <MissingRecord title="Заявка недоступна" to={back.to} action={back.label === 'Уведомления' ? 'К уведомлениям' : 'К моим заявкам'} />
      ) : (
        <>
          <PageHeader title="Заявка" titleRef={title} back={{...back,useOrigin:false}} lead={!request.loading && !request.error && request.data ? <span className="p-request-header-facts"><span>{request.data.subject}</span>{budgetText(request.data) && <span>Бюджет: {budgetText(request.data)}</span>}</span> : undefined} />
          <QueryView query={{ ...request, data:verified, reload }} empty={() => null}>
            {(r) => <Detail key={r.id} request={r} requestVerified={!request.loading && !request.error} responses={responses} onChange={request.setData} onRefresh={refresh} title={title} />}
          </QueryView>
        </>
      )}
    </AppLayout>
  );
}

function Detail({ request, requestVerified, responses, onChange, onRefresh, title }: { request: StudyRequest; requestVerified: boolean; responses: ReturnType<typeof useQuery<Awaited<ReturnType<typeof api.listResponses>>>>; onChange: (r: StudyRequest) => void; onRefresh: () => void; title: RefObject<HTMLHeadingElement | null> }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  // During revalidation the old replies must be unmounted. Keep only the id
  // of the attempted action, never a cached reply or the server error body.
  const [failedResponse, setFailedResponse] = useState<string | null>(null);
  const refreshedFailure = requestVerified && !responses.loading && !responses.error ? failedResponse : null;
  const restore = useRef(false);
  const closeError = useRef<HTMLDivElement>(null);
  const renew = useMutation(async () => {
    try { return await api.renewRequest(request.id); }
    catch (error) {
      // A failure after the write is not a reason to extend again. Confirm the
      // new deadline of this exact request, not just another open entry.
      const uncertain = !(error instanceof ApiError) || error.status===408 || error.status>=500 || error.code==='not_expired';
      if (!uncertain) throw error;
      const current = await api.getRequest(request.id).catch(() => null);
      if (current?.id!==request.id || current.status!=='open' ||
          !(Date.parse(current.expiresAt)>Math.max(Date.now(),Date.parse(request.expiresAt)))) throw error;
      return current;
    }
  });
  const close = useMutation(async () => {
    try {
      return await api.closeRequest(request.id);
    } catch (error) {
      // Ответ мог потеряться после записи. Проверяем состояние, не повторяя POST.
      const current = await api.getRequest(request.id).catch(() => null);
      if (!current || current.status === 'open') throw error;
      return current;
    }
  });
  useLayoutEffect(() => {
    if (!close.error || !confirm) return;
    closeError.current?.focus({ preventScroll: true });
    closeError.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [close.error, confirm]);
  const dismiss = () => {
    if (close.pending) return;
    close.reset();
    setConfirm(false);
  };
  const open = request.status === 'open';
  const doClose = async () => {
    const done = await close.run();
    if (!done) return;
    restore.current = true;
    onChange(done);
    setConfirm(false);
    responses.reload();
    if (done.status === 'closed') toast('Заявка снята с публикации');
  };
  useLayoutEffect(() => {
    if (!restore.current || open) return;
    restore.current = false;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'center' });
  }, [open, title]);
  return (
    <>
      {request.linkedLesson && <Note tone={['confirmed','completed'].includes(request.linkedLesson.status) ? 'ok' : 'plain'} action={<Button size="s" to={`/me/lessons/${request.linkedLesson.id}`}>Открыть запись</Button>}>{bookingNotices[request.linkedLesson.status]}</Note>}
      {!request.linkedLesson && request.status === 'booked' && <Note tone="ok" action={<Button size="s" to="/me/lessons">Мои уроки</Button>}>Вы записались по этой заявке.</Note>}
      {request.status === 'paused' && <Note tone="plain" action={<Button size="s" to="/me/requests">Выбрать заявку</Button>}>Заявка приостановлена. Отклики сохранены.</Note>}
      {request.status === 'expired' && <Note tone="plain" icon="clock" action={<Button size="s" loading={renew.pending} disabled={!requestVerified} onClick={async () => {
        const renewed = await renew.run();
        if (renewed) { onChange(renewed); toast('Заявка продлена на 7 дней'); }
      }}>Продлить на 7 дней</Button>}>Срок заявки истёк.</Note>}
      {renew.error && <FormError error={renew.error} />}
      {request.status === 'closed' && <Note tone="plain" icon="check">Заявка снята с публикации. Полученные отклики остаются здесь.</Note>}
      <div className="p-request-detail">
        <Section title="Отклики" className="p-request-replies" lead={!responses.loading && !responses.error && responses.data?.length ? <span className="p-replies-count">Получено: {responses.data.length}</span> : undefined}>
          {refreshedFailure && responses.data && !responses.data.some(r => r.id === refreshedFailure) &&
            <Note tone="bad">Этот отклик больше недоступен.</Note>}
          {responses.error ? (responses.status === 401 || responses.status === 403 || responses.status === 404
            ? <Note tone="plain">Отклики недоступны.</Note>
            : <Note tone="bad" action={<Button variant="line" size="s" onClick={responses.reload}>Повторить</Button>}>Не удалось загрузить отклики.</Note>)
            : responses.loading ? <LoadingList rows={2} height={180} /> : <QueryView
            query={responses}
            loading={<LoadingList rows={2} height={180} />}
            empty={(list) => {
              if (list.length) return null;
              return open
                ? <EmptyState icon="inbox" title="Откликов пока нет" text="Здесь появятся предложения репетиторов. Вы сами решите, кому написать." />
                : <EmptyState icon="inbox" title="Откликов не было" text="Эта заявка больше не принимает отклики." />;
            }}
          >
            {(list) => (
              <StudentWindow scope={'replies-'+request.id} items={list} selector=".p-response-card">{visible=><div className="trk-list">
                {visible.map((r) => (
                  <ResponseCard key={r.id} response={r} requestStatus={request.status} canBook={request.linkedLesson?.status !== 'pending'}
                    onResponseChange={value=>responses.setData(prev=>(prev??[]).map(item=>item.id===value.id?value:item))}
                    onRequestChange={onChange} refreshFailed={refreshedFailure === r.id}
                    clearFailure={() => setFailedResponse(null)} onRefresh={() => { setFailedResponse(r.id); onRefresh(); }} />
                ))}
              </div>}</StudentWindow>
            )}
          </QueryView>}
        </Section>
        <Section title="Ваша заявка" className="p-request-context">
          <RequestCard own request={request} actions={open ? <Button size="s" variant="line" disabled={!requestVerified} onClick={() => setConfirm(true)}>Снять с публикации</Button> : undefined} />
        </Section>
      </div>
      <Modal open={confirm} dismissible={!close.pending} className="p-request-close-sheet"
        onClose={dismiss}
        title="Снять заявку с публикации?"
        footer={<>
          <Button variant="line" disabled={close.pending} onClick={dismiss}>Не сейчас</Button>
          <Button variant="danger" onClick={doClose} loading={close.pending}>Снять</Button>
        </>}>
        <p className="cap">Репетиторы перестанут её видеть и не смогут откликаться. Уже полученные отклики останутся здесь.</p>
        {close.error && <div ref={closeError} className="p-response-error" tabIndex={-1}><FormError error={close.error} /></div>}
      </Modal>
    </>
  );
}
