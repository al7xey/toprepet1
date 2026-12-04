import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { AssistantMessage, AssistantSource, AssistantThread } from '../../api/types';
import { timeLabel } from '../../lib/format';
import { BackLink, Button, ConfirmDialog, FormError, Icon, IconButton, TutorCard, useToast } from '../../ui';

const SOURCE_LABEL: Record<AssistantSource, string> = {
  gigachat: 'Ответ составила нейросеть GigaChat',
  rules: 'Ответ по правилам сайта, нейросеть недоступна',
  template: 'Шаблон без нейросети',
};

/** Чем составлен ответ: пишем честно, чтобы правила не выдавались за работу модели. */
export function SourceNote({ source }: { source: AssistantSource | null }) {
  return source ? <span className="as-source">{SOURCE_LABEL[source]}</span> : null;
}

function DraftBlock({ message, thread, onCreated }: { message: AssistantMessage; thread: AssistantThread; onCreated: (requestId: string) => void }) {
  const draft = message.draft;
  const create = useMutation(() => api.createRequestFromAssistant(thread.id));
  const [asking, setAsking] = useState(false);
  if (!draft) return null;
  const rows = [
    ['Предмет', draft.subjects.join(', ')], ['Цель', draft.goal], draft.level ? ['Класс', draft.level] : null,
    draft.schedule.length ? ['Время', draft.schedule.join(', ')] : null, draft.budgetMax ? ['Бюджет', `до ${draft.budgetMax} ₽`] : null,
  ].filter((row): row is string[] => row !== null);
  return (
    <section className="as-draft" aria-label="Черновик заявки">
      <b>Заявка для репетиторов</b>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>{draft.description}</p>
      {thread.requestId
        ? <Button to={`/me/requests/${thread.requestId}`} variant="line">Открыть заявку</Button>
        : <Button onClick={() => setAsking(true)} disabled={create.pending}>Создать заявку</Button>}
      {create.error && <FormError error={create.error} />}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} title="Опубликовать заявку?" text="Репетиторы по этому предмету увидят её и смогут откликнуться. Заявку можно закрыть в любой момент."
        confirmLabel="Опубликовать" onConfirm={async () => { setAsking(false); const request = await create.run(); if (request) onCreated(request.id); }} />
    </section>
  );
}

function Bubble({ message, thread, onCreated, last }: { message: AssistantMessage; thread: AssistantThread; onCreated: (id: string) => void; last: boolean }) {
  const mine = message.role === 'user';
  return (
    <div className={`tg-fragment as-item ${mine ? 'out' : 'in'}`}>
      <div className={`tg-msg ${mine ? 'out' : 'in'}`}>
        <div className="tg-message-body">
          <span className="tg-text">{message.text}</span>
          <small>{timeLabel(message.at)}</small>
        </div>
      </div>
      {!mine && <SourceNote source={message.source} />}
      {message.tutors.length > 0 && (
        <ul className="as-matches" aria-label="Подобранные репетиторы">
          {message.tutors.map(({ tutor, reasons }) => (
            <li key={tutor.id} className="as-match">
              <TutorCard tutor={tutor} compact />
              <ul className="as-reasons">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              <div className="as-actions">
                <Button to={`/teachers/${tutor.id}`} variant="line">Открыть анкету</Button>
                <Button to={`/book/${tutor.id}`}>Записаться</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {(last || thread.requestId) && message.draft && <DraftBlock message={message} thread={thread} onCreated={onCreated} />}
    </div>
  );
}

function History({ current, onOpen, onClose }: { current?: string; onOpen: (id: string) => void; onClose: () => void }) {
  const threads = useQuery('assistant-threads', () => api.listAssistantThreads());
  const remove = useMutation(async (id: string) => { await api.deleteAssistantThread(id); threads.reload(); return id; });
  return (
    <aside className="as-history" aria-label="История подборов">
      <header><b>История подборов</b><IconButton icon="x" label="Закрыть историю" onClick={onClose} /></header>
      {threads.loading && !threads.data && <p className="muted">Загружаем…</p>}
      {threads.data?.length === 0 && <p className="muted">Здесь появятся ваши разговоры с помощником.</p>}
      <ul>
        {threads.data?.map((t) => (
          <li key={t.id} className={t.id === current ? 'on' : ''}>
            <button type="button" onClick={() => onOpen(t.id)}>
              <b>{t.title}</b>
              <span>{t.matchedCount > 0 ? `Подобрано анкет: ${t.matchedCount}` : 'Подбор ещё не сделан'} · {new Date(t.updatedAt).toLocaleDateString('ru-RU')}</span>
            </button>
            <IconButton icon="trash" label={`Удалить разговор: ${t.title}`} onClick={() => void remove.run(t.id)} />
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** Чат с помощником внутри мессенджера: уточняет задачу, подбирает анкеты и оформляет заявку после подтверждения. */
export function AssistantPanel({ base }: { base: string }) {
  const toast = useToast();
  const status = useQuery('assistant-status', () => api.assistantStatus());
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [thread, setThread] = useState<AssistantThread | null>(null);
  const [text, setText] = useState('');
  const [history, setHistory] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const open = useMutation(async (id: string | null) => {
    if (id) return api.getAssistantThread(id);
    const list = await api.listAssistantThreads();
    return list[0] ? api.getAssistantThread(list[0].id) : api.createAssistantThread();
  });
  const send = useMutation((value: string) => api.sendAssistantMessage(threadId!, value));
  const fresh = useMutation(() => api.createAssistantThread());
  const load = open.run;
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void load(null).then((detail) => { if (detail) { setThreadId(detail.thread.id); setThread(detail.thread); setMessages(detail.messages); } });
  }, [load]);
  useLayoutEffect(() => { const node = scroller.current; if (node) node.scrollTop = node.scrollHeight; }, [messages.length, send.pending]);
  const show = (detail: { thread: AssistantThread; messages: AssistantMessage[] }) => { setThreadId(detail.thread.id); setThread(detail.thread); setMessages(detail.messages); setHistory(false); };
  const submit = async () => {
    const value = text.trim();
    if (!value || !threadId || send.pending) return;
    setText('');
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: value, at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    const result = await send.run(value);
    if (result) { setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-')), ...result.messages]); setThread(result.thread); }
    else setText(value);
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } };
  const lastWithDraft = [...messages].reverse().find((m) => m.draft)?.id;
  const ai = status.data?.ai;
  return (
    <>
      <header className="tg-head as-head">
        <BackLink to={base} className="tg-back">Назад к списку</BackLink>
        <span className="tg-peer"><span className="tg-head-text"><b>Помощник TopRepet</b><small>{ai === undefined ? 'Подбор репетитора' : ai ? 'Отвечает нейросеть GigaChat' : 'Подбор по правилам: нейросеть недоступна'}</small></span></span>
        <span className="as-head-actions">
          <IconButton icon="list" label="История подборов" onClick={() => setHistory((v) => !v)} />
          <IconButton icon="plus" label="Новый разговор" disabled={fresh.pending} onClick={() => void fresh.run().then((detail) => { if (detail) { show(detail); toast('Начали новый разговор'); } })} />
        </span>
      </header>
      {history && <History current={threadId ?? undefined} onClose={() => setHistory(false)} onOpen={(id) => void open.run(id).then((detail) => { if (detail) show(detail); })} />}
      {(open.error || fresh.error) && <FormError error={open.error ?? fresh.error} />}
      <div className="tg-thread as-thread" ref={scroller} aria-live="polite">
        {open.pending && messages.length === 0 && <p className="muted tg-note">Открываем разговор…</p>}
        {thread && messages.map((m) => <Bubble key={m.id} message={m} thread={thread} last={m.id === lastWithDraft} onCreated={(requestId) => { setThread({ ...thread, requestId }); toast('Заявка опубликована'); }} />)}
        {send.pending && <output className="as-typing">Помощник отвечает…</output>}
      </div>
      <form className="tg-compose as-compose" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {send.error && <FormError error={send.error} />}
        <div className={`tg-compose-row${text.trim() ? ' has-draft' : ''}`}>
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} maxLength={1500}
            aria-label="Сообщение помощнику" placeholder="Опишите, с чем нужна помощь" className="tg-input" />
          <IconButton type="submit" className="tg-send" icon="arrow-up" label="Отправить" disabled={!text.trim() || send.pending || !threadId} />
        </div>
      </form>
    </>
  );
}

/** Строка помощника в списке диалогов: всегда первая. */
export function AssistantRow({ to, active }: { to: string; active: boolean }) {
  return (
    <Link className={`tg-row as-row${active ? ' on' : ''}`} to={to}>
      <span className="tg-row-avatar as-avatar" aria-hidden="true"><Icon name="chat-round" /></span>
      <span className="tg-row-link">
        <span className="tg-row-text"><b>Помощник TopRepet</b><span className="tg-last-message">Подберёт репетитора по вашему запросу</span></span>
      </span>
    </Link>
  );
}
