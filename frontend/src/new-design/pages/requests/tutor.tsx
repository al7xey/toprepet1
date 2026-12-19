import { useState } from 'react';
import { api, studentPriceOf } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { StudyRequest } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { bookingWhenLabel, fromRub, rub } from '../../lib/format';
import { RESPONSE_MESSAGE_LIMIT, textLength } from '../../lib/request-limits';
import { Button, EmptyState, FormError, LoadingList, Modal, Note, PageHeader, Icon, QueryView, SlotPicker, Status, SuccessOverlay, Tabs, TextArea, TextField } from '../../ui';
import { budgetText, RequestCard, REQUEST_STATUS } from './parts';

type Scope = 'feed' | 'mine';

/** Заявки учеников и мои отклики для репетитора. */
export default function TutorRequestsPage() {
  const [scope, setScope] = useState<Scope>('feed');
  const [sent, setSent] = useState(false);
  const [responding, setResponding] = useState<StudyRequest | null>(null);
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const placement = useQuery('placement', () => api.getPlacement());
  const feed = useQuery('open-requests', () => api.listOpenRequests(null));
  const mine = useQuery('my-responses', () => api.listMyResponses());
  const answered = new Set((mine.data ?? []).map((x) => x.requestId));
  const published = profile.data?.status === 'published';

  return (
    <AppLayout role="tutor">
      <PageHeader title="Заявки" />
      {profile.data && !published && <Note tone="info" icon="edit" action={<Button size="s" to="/tutor/profile/edit">Заполнить анкету</Button>}>Откликаться можно после публикации анкеты.</Note>}
      {published && placement.data && !placement.data.visible && <Note tone="info" icon="info" action={<Button size="s" to="/tutor/finance">Размещение</Button>}>Для отклика анкета должна быть видна ученикам.</Note>}
      {published && placement.error && <Note tone="info" icon="info" action={<Button size="s" onClick={placement.reload}>Повторить</Button>}>Не удалось проверить видимость анкеты.</Note>}
      <Tabs<Scope> items={[{ value: 'feed', label: 'Новые заявки' }, { value: 'mine', label: 'Мои отклики', count: mine.data?.length }]} value={scope} onChange={setScope} />
      {scope === 'feed' ? (
        <>
          <QueryView query={feed} loading={<LoadingList rows={3} height={200} />} empty={(list) => (list.length ? null : <EmptyState icon="list" title="Новых заявок нет" text="Здесь появляются заявки по вашим предметам и заявки с другим предметом. Загляните позже." />)}>
            {(list) => (
              <div className="trk-list">
                {list.map((r) => (
                  <RequestCard key={r.id} request={r} forTutor showStatus={false} actions={answered.has(r.id)
                    ? <Status tone="ok" icon="check">Вы откликнулись</Status>
                    : <Button size="s" onClick={() => setResponding(r)} disabled={!published || !placement.data?.visible}>Откликнуться</Button>} />
                ))}
              </div>
            )}
          </QueryView>
        </>
      ) : (
        <QueryView query={mine} loading={<LoadingList rows={2} height={200} />} empty={(list) => (list.length ? null : <EmptyState icon="send" title="Откликов пока нет" text="Откликнитесь на подходящую заявку, и она появится здесь." actions={<Button onClick={() => setScope('feed')}>К заявкам</Button>} />)}>
          {(list) => (
            <div className="trk-list">
              {list.map((x) => (
                <RequestCard key={x.id} request={x.request} forTutor showStatus={false} actions={<span className="muted sm">{x.status === 'accepted' ? 'Ученик принял отклик' : `Ваш отклик: ${fromRub(x.price)} · ${REQUEST_STATUS[x.request.status].text.toLowerCase()}`}</span>} />
              ))}
            </div>
          )}
        </QueryView>
      )}
      {responding && profile.data && <RespondModal request={responding} defaultPrice={profile.data.price} onClose={() => setResponding(null)} onDone={() => { setResponding(null); setSent(true); }} />}
      {sent && <SuccessOverlay title="Отклик отправлен" text="Ученик увидит его в заявке" delay={1300} onDone={() => { setSent(false); feed.reload(); mine.reload(); }} />}
    </AppLayout>
  );
}

function RespondModal({ request, defaultPrice, onClose, onDone }: { request: StudyRequest; defaultPrice: number; onClose: () => void; onDone: () => void }) {
  const budget = budgetText(request);
  const [price, setPrice] = useState(defaultPrice || 1500);
  const [message, setMessage] = useState('');
  const [slots, setSlots] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<{ price?: string; message?: string }>({});
  const me = useQuery('my-profile', () => api.getMyProfile());
  const from = useState(() => new Date().toISOString())[0];
  const mySlots = useQuery(me.data ? `my-slots-${me.data.slug}` : null, () => api.getTutorSlots(me.data?.slug ?? '', from, 14));
  const send = useMutation((input: { price: number; message: string; slots: string[] }) => api.respondToRequest(request.id, input));

  const submit = async () => {
    const found: { price?: string; message?: string } = {};
    if (!Number.isInteger(price) || price < 300) found.price = 'Цена от 300 ₽ за урок';
    if (!message.trim()) found.message = 'Напишите ученику сообщение';
    else if (textLength(message) > RESPONSE_MESSAGE_LIMIT) found.message = `Сократите сообщение до ${RESPONSE_MESSAGE_LIMIT} символов`;
    setError(found);
    if (found.price || found.message) return;
    if (await send.run({ price, message: message.trim(), slots })) onDone();
  };
  return (
    <Modal open dismissible={!send.pending} onClose={onClose} width={640} title="Отклик на заявку" footer={<><Button variant="fill" disabled={send.pending} onClick={onClose}>Отмена</Button><Button onClick={submit} loading={send.pending}>Отправить</Button></>}>
      <Note tone="plain" icon="info"><b className="trk-note-title">{request.subject}</b><span className="trk-note-line">{request.level}</span><span className="trk-note-line">{budget ? `Бюджет ученика ${budget}` : 'Бюджет обсудите с учеником'}</span></Note>
      <TextField label="Ваша цена за урок, ₽" type="number" inputMode="numeric" min={300} step={50} value={price || ''} onChange={(e) => { setPrice(Number(e.target.value)); setError((c) => ({ ...c, price: undefined })); }} error={error.price} hint={price ? `Ученик увидит ${rub(studentPriceOf(price))}. Вы получите ${rub(price)} за урок` : undefined} />
      <TextArea label="Сообщение ученику" rows={4} value={message} onChange={(e) => { setMessage(e.target.value); setError((c) => ({ ...c, message: undefined })); }} error={error.message} hint={`Как будете заниматься. Без телефонов и ссылок. ${textLength(message)} из ${RESPONSE_MESSAGE_LIMIT} символов.`} />
      <div className="g8">
        <b className="label">Время, на которое можно записаться ({slots.length} из 6)</b>
        <SlotPicker slots={mySlots.data ?? []} value={picked} values={slots} onChange={(start) => { if (slots.length < 6 || slots.includes(start)) setPicked(start); setSlots((list) => (list.includes(start) ? list.filter((x) => x !== start) : list.length >= 6 ? list : [...list, start])); }} days={14} loading={mySlots.loading && !mySlots.data} />
        {slots.length > 0 && <div className="trk-chosen">{slots.map((s) => <button key={s} type="button" className="trk-chosen-chip" onClick={() => setSlots(slots.filter((x) => x !== s))} aria-label={`Убрать ${bookingWhenLabel(s)}`}>{bookingWhenLabel(s)}<Icon name="x" /></button>)}</div>}
      </div>
      <FormError error={send.error} />
    </Modal>
  );
}
