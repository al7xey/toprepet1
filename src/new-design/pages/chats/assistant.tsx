import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useMutation } from '../../api/hooks';
import type { AssistantMessage, AssistantSource } from '../../api/types';
import { timeLabel } from '../../lib/format';
import { BackLink, Button, FormError, IconButton, TutorCard } from '../../ui';

const SOURCE_LABEL: Record<AssistantSource, string> = {
  gigachat: 'Ответ составила нейросеть GigaChat',
  rules: 'Ответ по правилам сайта',
  template: 'Шаблон без нейросети',
};

/** Подпись под черновиком плана занятия: показываем, составил ли его ИИ или это шаблон. */
export function SourceNote({ source }: { source: AssistantSource | null }) {
  return source ? <span className="as-source">{SOURCE_LABEL[source]}</span> : null;
}

/** Значок Ai-репета: оранжевый круг с искрами. */
export function AiAvatar({ size = 40 }: { size?: number }) {
  return (
    <span className="as-avatar" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size * 0.6} height={size * 0.6} fill="none">
        <path d="M14 5l2.2 6.3L22.5 13.5 16.2 15.7 14 22l-2.2-6.3L5.5 13.5l6.3-2.2L14 5z" fill="#fff" />
        <path d="M24 17l1.1 3 3 1.1-3 1.1L24 25l-1.1-2.8-3-1.1 3-1.1L24 17z" fill="#fff" />
      </svg>
    </span>
  );
}

function Bubble({ message }: { message: AssistantMessage }) {
  const mine = message.role === 'user';
  return (
    <div className={`tg-fragment as-item ${mine ? 'out' : 'in'}`}>
      <div className={`tg-msg ${mine ? 'out' : 'in'}`}>
        <div className="tg-message-body">
          <span className="tg-text">{message.text}</span>
          <small>{timeLabel(message.at)}</small>
        </div>
      </div>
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
    </div>
  );
}

/** Чат с Ai-репетом внутри мессенджера: объясняет задания и подбирает репетиторов. Разговор хранится на сервере. */
export function AssistantPanel({ base }: { base: string }) {
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const open = useMutation(async () => {
    const list = await api.listAssistantThreads();
    return list[0] ? api.getAssistantThread(list[0].id) : api.createAssistantThread();
  });
  const send = useMutation((value: string) => api.sendAssistantMessage(threadId!, value));
  const photo = useMutation((file: File) => api.sendAssistantPhoto(threadId!, file, text.trim() || undefined));
  const fileInput = useRef<HTMLInputElement>(null);
  const load = open.run;
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void load().then((detail) => { if (detail) { setThreadId(detail.thread.id); setMessages(detail.messages); } });
  }, [load]);
  useLayoutEffect(() => { const node = scroller.current; if (node) node.scrollTop = node.scrollHeight; }, [messages.length, send.pending, photo.pending]);
  const submit = async () => {
    const value = text.trim();
    if (!value || !threadId || send.pending) return;
    setText('');
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: value, at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    const result = await send.run(value);
    if (result) setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-')), ...result.messages]);
    else setText(value);
  };
  const pick = async (file?: File) => {
    if (!file || !threadId || photo.pending || send.pending) return;
    const caption = text.trim();
    setText('');
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: caption ? `Фото задания. ${caption}` : 'Фото задания', at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    const result = await photo.run(file);
    if (result) setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-')), ...result.messages]);
    else { setMessages((prev) => prev.filter((m) => !m.id.startsWith('local-'))); setText(caption); }
    if (fileInput.current) fileInput.current.value = '';
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } };
  return (
    <>
      <header className="tg-head as-head">
        <BackLink to={base} className="tg-back">Назад к списку</BackLink>
        <span className="tg-peer"><span className="tg-head-text"><b>Ai-репет</b><small className="as-online">онлайн</small></span></span>
        <AiAvatar />
      </header>
      {open.error && <FormError error={open.error} />}
      <div className="tg-thread as-thread" ref={scroller} aria-live="polite">
        {open.pending && messages.length === 0 && <p className="muted tg-note">Открываем разговор…</p>}
        {messages.map((m) => <Bubble key={m.id} message={m} />)}
        {(send.pending || photo.pending) && <output className="as-typing">Ai-репет печатает…</output>}
      </div>
      <form className="tg-compose as-compose" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {(send.error || photo.error) && <FormError error={send.error ?? photo.error} />}
        <div className={`tg-compose-row${text.trim() ? ' has-draft' : ''}`}>
          <input ref={fileInput} type="file" accept="image/*" className="trk-sr" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
          <IconButton className="tg-attach" icon="attach" label="Прикрепить фото задания" disabled={!threadId || photo.pending || send.pending} onClick={() => fileInput.current?.click()} />
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} maxLength={1500}
            aria-label="Сообщение Ai-репету" placeholder="Напишите задание или вопрос" className="tg-input" />
          <IconButton type="submit" className="tg-send" icon="arrow-up" label="Отправить" disabled={!text.trim() || send.pending || !threadId} />
        </div>
      </form>
    </>
  );
}

/** Строка Ai-репета в списке диалогов: всегда первая. */
export function AssistantRow({ to, active }: { to: string; active: boolean }) {
  return (
    <Link className={`tg-row as-row${active ? ' on' : ''}`} to={to}>
      <span className="tg-row-avatar"><AiAvatar size={52} /></span>
      <span className="tg-row-link">
        <span className="tg-row-text"><b>Ai-репет</b><span className="tg-last-message">Объяснит задание или подберёт репетитора</span></span>
      </span>
    </Link>
  );
}
