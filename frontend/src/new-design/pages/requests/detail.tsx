import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { StudyRequest } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingList, Note, PageHeader, QueryView, Section, useToast } from '../../ui';
import { RequestCard, ResponseCard } from './parts';

/** Ученик сам решает, с кем из откликнувшихся начать общение. */
export default function RequestDetailPage() {
  const { id = '' } = useParams();
  const request = useQuery(`request-${id}`, () => api.getRequest(id));
  const responses = useQuery(`responses-${id}`, () => api.listResponses(id));
  const { state } = useLocation();
  const title = useRef<HTMLHeadingElement>(null);
  const back = typeof state?.from === 'string' && /^\/me\/notifications\/?$/.test(state.from)
    ? { to: '/me/notifications', label: 'Уведомления' }
    : { to: request.data && request.data.status !== 'open' ? '/me/requests?status=closed' : '/me/requests', label: 'Мои заявки' };
  const unavailable = !request.data && (request.status === 403 || request.status === 404);
  const reload = () => {
    title.current?.focus({ preventScroll: true });
    request.reload();
    responses.reload();
  };
  return (
    <AppLayout role="student" narrow>
      <PageHeader title="Заявка" titleRef={title} back={back} />
      {unavailable ? <ErrorState text={request.error ?? 'Заявка недоступна'} /> : (
        <QueryView query={{ ...request, reload }} empty={() => null}>
          {(r) => <Detail request={r} responses={responses} onChange={request.setData} title={title} />}
        </QueryView>
      )}
    </AppLayout>
  );
}

function Detail({ request, responses, onChange, title }: { request: StudyRequest; responses: ReturnType<typeof useQuery<Awaited<ReturnType<typeof api.listResponses>>>>; onChange: (r: StudyRequest) => void; title: RefObject<HTMLHeadingElement | null> }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const restore = useRef(false);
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
      {request.status === 'booked' && <Note tone="ok">Вы записались по этой заявке. Уроки — в разделе «Занятия».</Note>}
      {request.status === 'expired' && <Note tone="plain" icon="clock">Срок заявки истёк. Создайте новую, если помощь ещё нужна.</Note>}
      <Section title="Отклики">
        <QueryView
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
            <div className="trk-list">
              {list.map((r) => (
                <ResponseCard key={r.id} response={r} open={open} />
              ))}
            </div>
          )}
        </QueryView>
      </Section>
      <Section title="Ваша заявка">
        <RequestCard request={request} actions={open ? <Button size="s" variant="line" onClick={() => setConfirm(true)}>Снять с публикации</Button> : undefined} />
      </Section>
      <ConfirmDialog open={confirm} error={close.error}
        onClose={() => { if (!close.pending) { close.reset(); setConfirm(false); } }}
        onConfirm={doClose} pending={close.pending} title="Снять заявку с публикации?" text="Репетиторы перестанут её видеть и не смогут откликаться. Уже полученные отклики останутся здесь." confirmLabel="Снять" variant="danger" />
    </>
  );
}
