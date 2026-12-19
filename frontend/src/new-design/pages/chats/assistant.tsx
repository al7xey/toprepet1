import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { subjects } from '../../../entities/lesson';
import { api } from '../../api';
import { ApiError } from '../../api/contract';
import { useMutation, useQuery } from '../../api/hooks';
import type { AssistantMessage, AssistantSource, AssistantThread, AssistantThreadDetail } from '../../api/types';
import { timeLabel } from '../../lib/format';
import { Button, FormError, IconButton, Modal, SelectField, TutorCard } from '../../ui';
import { PhotoReview } from './assistant-photo';

import { ASSISTANT_MESSAGE_LIMIT as MESSAGE_LIMIT, textLength } from '../../lib/request-limits';
const SOURCE_LABEL: Record<AssistantSource, string> = {
  gigachat: 'Ответ составила нейросеть GigaChat',
  rules: 'Ответ по правилам сайта',
  template: 'Шаблон без нейросети',
};
const SUBJECT_OPTIONS = [{ value: '', label: 'Выберите предмет' }, ...subjects.filter((s) => s !== 'Другой предмет')];

/** Подпись под черновиком плана занятия: показываем, составил ли его ИИ или это шаблон. */
export function SourceNote({ source }: { source: AssistantSource | null }) {
  return source ? <span className="as-source">{SOURCE_LABEL[source]}</span> : null;
}

/** Значок ИИ-помощника: оранжевый круг с искрами. */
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
          <span className="tg-text">{mine ? message.text : message.text.replace(/^Привет! Я Ai-репет\./, 'Привет! Я ИИ-помощник.')}</span>
          <small>{timeLabel(message.at)}</small>
        </div>
      </div>
      {!mine && <SourceNote source={message.source} />}
      {!mine && message.subjectCatalogUrl && (
        <Button to={message.subjectCatalogUrl} variant="line">Репетиторы по этому предмету</Button>
      )}
      {message.tutors.length > 0 && (
        <ul className="as-matches" aria-label="Подобранные репетиторы">
          {message.tutors.map(({ tutor, reasons }) => (
            <li key={tutor.id} className="as-match">
              <TutorCard tutor={tutor} compact />
              <ul className="as-reasons">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              <div className="as-actions">
                <Button to={`/teachers/${tutor.id}`} variant="line">Открыть анкету</Button>
                <Button to={`/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`}>Написать</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {message.draft && <Button variant="line" to="/me/requests/new" state={{ assistantDraft: message.draft }}>Проверить и оформить заявку</Button>}
    </div>
  );
}

/** Чат с ИИ-помощником внутри мессенджера: объясняет задания и подбирает репетиторов. Разговор хранится на сервере. */
export function AssistantPanel() {
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const status = useQuery('assistant-status', () => api.assistantStatus());
  const [{ text, other }, setDraft] = useState({ text: '', other: '' });
  const setText = (value: string) => setDraft(current => ({ ...current, text: value }));
  // Unsent questions stay in memory only, and never follow a student into another task.
  const drafts = useRef(new Map<string, { text: string; other: string }>());
  const needsFreshThread = useRef(false);
  const length = textLength(text.trim());
  const tooLong = length > MESSAGE_LIMIT;
  const showCounter = length >= MESSAGE_LIMIT - 100;
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const photoRequestKey = useRef<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const historyGeneration = useRef(0);
  const [olderHistory, setOlderHistory] = useState<{ items: AssistantThread[]; nextCursor: string | null }>();
  const [olderError, setOlderError] = useState('');
  const [olderPending, setOlderPending] = useState(false);
  const [removedHistoryIds, setRemovedHistoryIds] = useState<Set<string>>(() => new Set());
  const moreHistory = useRef<HTMLDivElement>(null);
  const nextHistoryFocus = useRef<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const deleteActions = useRef<HTMLDivElement>(null);
  const historyList = useRef<HTMLUListElement>(null);
  const historyActions = useRef<HTMLDivElement>(null);
  const previousDeleteId = useRef<string | null | undefined>(null);
  useLayoutEffect(() => {
    const previous = previousDeleteId.current;
    previousDeleteId.current = deleteId;
    if (!historyOpen) return;
    if (deleteId) {
      // The history and confirmation share one dialog; changing its content does not reopen it.
      deleteActions.current?.querySelector<HTMLButtonElement>('.as-delete-cancel')?.focus();
    } else if (previous !== null) {
      const row = [...(historyList.current?.children ?? [])].find(
        (item) => item instanceof HTMLElement && item.dataset.threadId === previous,
      );
      const button = row?.querySelector<HTMLButtonElement>('.as-history-remove');
      const fallback = historyActions.current?.querySelector<HTMLButtonElement>('button');
      (button ?? fallback)?.focus();
    }
  }, [deleteId, historyOpen]);
  const history = useQuery(historyOpen ? `assistant-history-${historyVersion}` : null, () => api.listAssistantHistory());
  const historyItems = [...new Map([...(history.data?.items ?? []), ...(olderHistory?.items ?? [])]
    .filter((thread) => !removedHistoryIds.has(thread.id))
    .map((thread) => [thread.id, thread])).values()];
  const nextHistoryCursor = olderHistory ? olderHistory.nextCursor : history.data?.nextCursor;
  const showHistory = () => {
    setHistoryVersion(++historyGeneration.current);
    setOlderHistory(undefined);
    setOlderError('');
    setOlderPending(false);
    setRemovedHistoryIds(new Set());
    setHistoryOpen(true);
  };
  const loadOlderHistory = async () => {
    if (!nextHistoryCursor || olderPending) return;
    const generation = historyGeneration.current;
    setOlderPending(true);
    setOlderError('');
    try {
      const page = await api.listAssistantHistory(nextHistoryCursor);
      if (historyGeneration.current !== generation) return;
      if (moreHistory.current?.contains(document.activeElement)) {
        const knownIds = new Set(historyItems.map((thread) => thread.id));
        nextHistoryFocus.current = page.items.find((thread) => !knownIds.has(thread.id) && !removedHistoryIds.has(thread.id))?.id
          ?? (!page.nextCursor ? historyItems.at(-1)?.id ?? null : null);
      }
      setOlderHistory((current) => ({ items: [...(current?.items ?? []), ...page.items], nextCursor: page.nextCursor }));
    } catch (reason) {
      if (historyGeneration.current === generation) {
        setOlderError(reason instanceof ApiError ? reason.message : 'Не удалось загрузить старые разговоры.');
      }
    } finally {
      if (historyGeneration.current === generation) setOlderPending(false);
    }
  };
  useLayoutEffect(() => {
    const id = nextHistoryFocus.current;
    nextHistoryFocus.current = null;
    if (!id || !historyOpen) return;
    const row = Array.from(historyList.current?.children ?? []).find((item) => (item as HTMLElement).dataset.threadId === id);
    row?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [olderHistory, historyOpen]);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const open = useMutation(async (action?: 'new', id?: string) => {
    if (action === 'new') return api.createAssistantThread();
    if (id) return api.getAssistantThread(id);
    const list = await api.listAssistantThreads();
    return list[0] ? api.getAssistantThread(list[0].id) : api.createAssistantThread();
  });
  const remove = useMutation(async (id: string) => { await api.deleteAssistantThread(id); return true; });
  const failedQuestion = useRef<string | null>(null);
  const send = useMutation((value: string) => api.sendAssistantMessage(threadId!, value));
  const photo = useMutation((file: File, caption: string, key: string) => api.sendAssistantPhoto(threadId!, file, caption || undefined, key));
  const [jobId, setJobId] = useState<string | null>(null);
  const [pollError, setPollError] = useState(false);
  const maxPolls = Math.ceil(((status.data?.photoMaxAgeSeconds ?? 900) + 60) / 4) + 10;
  const photoBusy = photo.pending || jobId !== null;
  const fileInput = useRef<HTMLInputElement>(null);
  const load = open.run;
  const display = (detail: AssistantThreadDetail) => {
    setThreadId(detail.thread.id);
    setMessages(detail.messages);
    setJobId(detail.pendingPhotoId ?? null);
    setPollError(false);
  };
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void load().then((detail) => { if (detail) display(detail); });
  }, [load]);
  useEffect(() => {
    if (!threadId || !jobId || pollError) return;
    let active = true;
    let polls = 0;
    const poll = async () => {
      try {
        const job = await api.getAssistantPhoto(threadId, jobId);
        if (!active) return;
        if ('messages' in job) {
          const ids = new Set(job.messages.map((m) => m.id));
          setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-') && !ids.has(m.id)), ...job.messages]);
          setJobId(null);
        } else if (++polls >= maxPolls) {
          setPollError(true);
        } else {
          timer = window.setTimeout(poll, polls < 10 ? 1500 : 4000);
        }
      } catch {
        if (active) setPollError(true);
      }
    };
    let timer = window.setTimeout(poll, 800);
    return () => { active = false; window.clearTimeout(timer); };
  }, [threadId, jobId, pollError, maxPolls]);
  useLayoutEffect(() => { const node = scroller.current; if (node) node.scrollTop = node.scrollHeight; }, [messages.length, send.pending, photoBusy, pollError]);
  // The composer is absolute. Availability/error messages make it taller on phones;
  // reserve its actual height so the last recommendation and CTA can be tapped.
  useLayoutEffect(() => {
    const form = composer.current;
    const thread = scroller.current;
    const main = form?.closest<HTMLElement>('.tg-main');
    if (!form || !thread || !main) return;
    const measure = () => {
      const wasAtBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 24;
      main.style.setProperty('--chat-composer-height', `${form.getBoundingClientRect().height}px`);
      if (wasAtBottom) thread.scrollTop = thread.scrollHeight;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(form);
    measure();
    return () => { observer.disconnect(); main.style.removeProperty('--chat-composer-height'); };
  }, []);
  useLayoutEffect(() => {
    const input = composer.current?.querySelector('textarea');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
  }, [text, status.data?.photo]);
  const submit = async () => {
    const value = text.trim();
    if (!value || tooLong || !threadId || send.pending || photoBusy) return;
    // Keep the next question editable; a failed send must never overwrite it.
    setDraft({ text: other, other: '' });
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: value, at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    const result = await send.run(value);
    failedQuestion.current = result ? null : value;
    if (result) setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-')), ...result.messages]);
    else {
      setMessages((prev) => prev.filter((m) => !m.id.startsWith('local-')));
      setDraft(current => current.text ? { text: current.text, other: text } : { text, other: '' });
    }
  };
  const pick = (file?: File) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !status.data?.photo || !threadId || photoBusy || send.pending) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setFileError('Выберите фото JPG, PNG или WebP до 8 МБ.'); return;
    }
    photo.reset();
    photoRequestKey.current = crypto.randomUUID();
    setFileError('');
    setSelectedFile(file);
  };
  const sendPhoto = async (file: File, caption: string) => {
    if (!threadId || !photoRequestKey.current || photoBusy || send.pending || [...caption].length > 500) return false;
    const result = await photo.run(file, caption, photoRequestKey.current);
    if (!result) return false;
    // Only the accepted caption supersedes the failed text, not an unrelated pending draft.
    if (failedQuestion.current === caption) {
      failedQuestion.current = null;
      send.reset();
    }
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: caption ? `Фото задания. ${caption}` : 'Фото задания', at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    setText('');
    setSelectedFile(null);
    setJobId(result.id);
    return true;
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } };
  const resetComposer = (value = { text: '', other: '' }) => {
    setDraft(value);
    setFileError('');
    setSelectedFile(null);
    photoRequestKey.current = null;
    failedQuestion.current = null;
    send.reset();
    photo.reset();
  };
  const lastOpenAction = useRef<{ action?: 'new'; id?: string }>({});
  const chooseThread = async (action?: 'new', id?: string) => {
    lastOpenAction.current = { action, id };
    const detail = await load(needsFreshThread.current && !id ? 'new' : action, id);
    if (!detail) return;
    if (threadId !== detail.thread.id) {
      if (threadId && !needsFreshThread.current && (text || other)) drafts.current.set(threadId, { text, other });
      resetComposer(drafts.current.get(detail.thread.id));
      drafts.current.delete(detail.thread.id);
    }
    needsFreshThread.current = false;
    display(detail);
    setHistoryOpen(false);
  };
  const confirmDelete = async () => {
    if (!deleteId || !await remove.run(deleteId)) return;
    drafts.current.delete(deleteId);
    if (deleteId === threadId) {
      needsFreshThread.current = true;
      resetComposer();
      setThreadId(null);
      setMessages([]);
      setJobId(null);
      setPollError(false);
      // When the current history is deleted, show a fresh conversation rather than another private thread.
      await chooseThread('new');
    }
    previousDeleteId.current = undefined;
    setDeleteId(null);
    setRemovedHistoryIds((ids) => new Set(ids).add(deleteId));
  };
  return (
    <>
      <header className="tg-head as-head">
        <div className="tg-peer"><div className="tg-head-text"><h1>ИИ-помощник</h1><small className="as-online">Разбор заданий и подбор репетиторов</small></div></div>
        <div className="as-head-actions">
          <IconButton icon="plus" label="Начать новый разговор" disabled={open.pending || send.pending || photoBusy} onClick={() => void chooseThread('new')} />
          <IconButton icon="clock" label="История разговоров с ИИ-помощником" disabled={open.pending || send.pending || photoBusy} onClick={showHistory} />
        </div>
      </header>

      <div className="tg-thread as-thread" ref={scroller} aria-live="polite">
        {open.error && !historyOpen && (
          <div className="tg-note">
            <FormError error={open.error} />
            <Button variant="line" onClick={() => void chooseThread(lastOpenAction.current.action, lastOpenAction.current.id)}>Открыть разговор ещё раз</Button>
          </div>
        )}
        {open.pending && messages.length === 0 && <p className="muted tg-note">Открываем разговор…</p>}
        {messages.map((m) => <Bubble key={m.id} message={m} />)}
        {threadId && messages.length === 1 && !text && !send.pending && !photoBusy && (
          <fieldset className="sky-prompts" aria-label="Начать вопрос">
            {['Объясни по шагам, как ', 'Проверь моё решение: ', 'Подбери репетитора по '].map(prompt => (
              <button key={prompt} type="button" onClick={() => {
                setText(prompt);
                composer.current?.querySelector('textarea')?.focus();
              }}>{prompt.trim()}…</button>
            ))}
          </fieldset>
        )}
        {messages.at(-1)?.needsSubject && !send.pending && <div className="as-subject-pick">
          <SelectField key={messages.at(-1)?.id} label="Предмет для подбора" options={SUBJECT_OPTIONS} defaultValue="" onChange={(e) => { if (e.target.value) setText(e.target.value); }} />
        </div>}
        {send.pending && <output className="as-typing">Готовим ответ…</output>}
        {photoBusy && !pollError && <output className="as-typing">{photo.pending ? 'Загружаем фото…' : 'Разбираем задание…'}</output>}
        {pollError && (
          <div className="tg-note">
            <FormError error="Ответ пока не удалось получить. Повторно отправлять фото не нужно." />
            <Button type="button" variant="line" onClick={() => setPollError(false)}>Проверить ещё раз</Button>
          </div>
        )}
      </div>
      <form ref={composer} className="tg-compose as-compose" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {(send.error || fileError) && <FormError error={send.error || fileError} />}
        {other && <Button type="button" variant="line" onClick={() => {
          setDraft({ text: other, other: text });
          composer.current?.querySelector('textarea')?.focus();
        }}>Другой черновик</Button>}
        <div className={`tg-compose-row${text.trim() ? ' has-draft' : ''}${!status.data?.photo ? ' as-no-photo' : ''}`}>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="trk-sr" tabIndex={-1} aria-hidden="true" disabled={!status.data?.photo} onChange={(e) => pick(e.target.files?.[0])} />
          {status.data?.photo && <IconButton className="tg-attach" icon="attach" label="Прикрепить фото задания" disabled={!threadId || photoBusy || send.pending} onClick={() => fileInput.current?.click()} />}
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
            aria-invalid={tooLong || undefined} aria-describedby={showCounter ? 'assistant-counter' : undefined}
            aria-label="Сообщение ИИ-помощнику" placeholder="Задайте вопрос" className="tg-input" />
          <IconButton type="submit" className="tg-send" icon="arrow-up" label="Отправить" disabled={!length || tooLong || send.pending || photoBusy || !threadId} />
        </div>
        {showCounter && <div id="assistant-counter" className="as-counter">
          {tooLong && <strong role="alert">Сократите вопрос.</strong>} {length} / {MESSAGE_LIMIT}
        </div>}
        {status.data && !status.data.photo && <p className="muted tg-note">Фото недоступны. {status.data.ai ? 'Введите условие или откройте ' : 'Можно подобрать репетитора или открыть '}
          <Link to="/learn">разборы заданий</Link>.</p>}
        {status.error && <p className="muted tg-note">Не удалось проверить доступность фото. <Button type="button" variant="line" onClick={status.reload}>Проверить ещё раз</Button></p>}
      </form>
      {selectedFile && status.data?.photo && <PhotoReview file={selectedFile} status={status.data} caption={text} onCaption={setText} error={photo.error}
        onClose={() => setSelectedFile(null)} onSend={sendPhoto} />}
      <Modal open={historyOpen} dismissible={!remove.pending && !open.pending} onClose={() => { if (!remove.pending && !open.pending) { historyGeneration.current++; setHistoryOpen(false); setDeleteId(null); remove.reset(); } }}
        title={deleteId ? 'Удалить разговор?' : 'История ИИ-помощника'}>
        {deleteId ? <>
          <p className="as-delete-title">{historyItems.find((item) => item.id === deleteId)?.title}</p>
          <p>Сообщения и временное фото этого разговора будут удалены. Уже опубликованные заявки останутся.</p>
          <FormError error={remove.error} />
          <div className="as-actions" ref={deleteActions}><Button className="as-delete-cancel" variant="line" disabled={remove.pending} onClick={() => setDeleteId(null)}>Отмена</Button>
            <Button loading={remove.pending || open.pending} onClick={() => void confirmDelete()}>Удалить разговор</Button></div>
        </> : <>
          <div ref={historyActions}><Button block disabled={open.pending} onClick={() => void chooseThread('new')}>Новый разговор</Button></div>
          <p className="as-history-note">В истории остаётся текст разбора, без фото задания.</p>
          <FormError error={history.error ?? open.error} />
          {history.loading && <p>Загружаем историю…</p>}
          {history.error && <Button variant="line" onClick={history.reload}>Повторить загрузку истории</Button>}
          {!history.loading && !history.error && !historyItems.length && <p>Пока нет сохранённых разговоров.</p>}
          <ul className="as-history-list" ref={historyList}>{historyItems.map((t) => <li key={t.id} data-thread-id={t.id} aria-current={t.id === threadId ? 'true' : undefined}>
            <Button variant="line" disabled={open.pending} onClick={() => void chooseThread(undefined, t.id)}>{t.title}{t.id === threadId ? ' (текущий)' : ''}</Button>
            <IconButton icon="trash" className="as-history-remove" label={t.id === threadId ? 'Удалить текущий разговор' : `Удалить: ${t.title}`} disabled={open.pending} onClick={() => { remove.reset(); setDeleteId(t.id); }} />
          </li>)}</ul>
          {nextHistoryCursor && <div className="as-history-more" ref={moreHistory}>
            <FormError error={olderError} />
            <Button block variant="line" aria-disabled={olderPending} onClick={() => void loadOlderHistory()}>
              {olderPending ? 'Загружаем старые разговоры…' : olderError ? 'Повторить загрузку старых разговоров' : 'Показать старые разговоры'}
            </Button>
          </div>}
        </>}
      </Modal>
    </>
  );
}

/** Строка ИИ-помощника в списке диалогов: всегда первая. */
export function AssistantRow({ to, active }: { to: string; active: boolean }) {
  return (
    <Link className={`tg-row as-row${active ? ' on' : ''}`} to={to}>
      <span className="tg-row-avatar"><AiAvatar size={52} /></span>
      <span className="tg-row-link">
        <span className="tg-row-text"><b>ИИ-помощник</b><span className="tg-last-message">Объяснит задание или подберёт репетитора</span></span>
      </span>
    </Link>
  );
}
