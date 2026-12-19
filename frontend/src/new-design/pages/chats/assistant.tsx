import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { subjects } from '../../../entities/lesson';
import { api } from '../../api';
import { ApiError } from '../../api/contract';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import type { AssistantMessage, AssistantSource, AssistantThread, AssistantThreadDetail } from '../../api/types';
import { timeLabel } from '../../lib/format';
import { Button, FormError, Icon, IconButton, Modal, SearchField, SelectField, Skeleton, TutorCard } from '../../ui';
import { PhotoReview } from './assistant-photo';

import './assistant-history.css';

import { ASSISTANT_MESSAGE_LIMIT as MESSAGE_LIMIT, textLength } from '../../lib/request-limits';
const SOURCE_LABEL: Record<AssistantSource, string> = {
  gigachat: 'Ответ составила нейросеть GigaChat',
  rules: 'Ответ по правилам сайта',
  template: 'Шаблон без нейросети',
};
const SUBJECT_OPTIONS = [{ value: '', label: 'Выберите предмет' }, ...subjects.filter((s) => s !== 'Другой предмет')];
const HISTORY_WIDE = '(min-width: 1100px), (min-width: 620px) and (max-width: 760px) and (max-height: 520px)';
const isHistoryWide = () => window.matchMedia(HISTORY_WIDE).matches;
const watchHistoryWidth = (onChange: () => void) => {
  const media = window.matchMedia(HISTORY_WIDE);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
};
const serverHistoryWidth = () => false;
const historyDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const historyFullDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
const historyQueryKey = (text: string) => text.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
const historyTitle = (thread: AssistantThread) => !thread.title.trim() || thread.title === 'Новый подбор' ? 'Разговор без вопроса' : thread.title;
function HistoryDate({ value }: { value: string }) {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return null;
  const date = time.getFullYear() === new Date().getFullYear() ? historyDate : historyFullDate;
  return <time dateTime={value} title={historyFullDate.format(time)}>{date.format(time)}</time>;
}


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
  const { user } = useSession();
  return <AssistantConversation key={user?.id ?? 'assistant-unavailable'} />;
}

function AssistantConversation() {
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [openingSelection, setOpeningSelection] = useState<string | null>(null);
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
  const docked = useSyncExternalStore(watchHistoryWidth, isHistoryWide, serverHistoryWidth);
  const [historySearch, setHistorySearch] = useState('');
  const [newInHistory, setNewInHistory] = useState<AssistantThread[]>([]);
  const dockHeading = useRef<HTMLHeadingElement>(null);
  const dock = useRef<HTMLElement>(null);
  const chatHeading = useRef<HTMLHeadingElement>(null);
  const historyTitleId = useId();
  const panelId = useId();
  const historyTrigger = useRef<HTMLDivElement>(null);
  const focusAfterHistory = useRef(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const historyGeneration = useRef(0);
  const [olderHistory, setOlderHistory] = useState<{ items: AssistantThread[]; nextCursor: string | null }>();
  const [olderError, setOlderError] = useState('');
  const [olderPending, setOlderPending] = useState(false);
  const olderBusy = useRef(false);
  const [removedHistoryIds, setRemovedHistoryIds] = useState<Set<string>>(() => new Set());
  const moreHistory = useRef<HTMLDivElement>(null);
  const nextHistoryFocus = useRef<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const deleteActions = useRef<HTMLDivElement>(null);
  const historyList = useRef<HTMLUListElement>(null);
  const filterInput = useRef<HTMLDivElement>(null);
  const historyActions = useRef<HTMLDivElement>(null);
  const previousDeleteId = useRef<string | null | undefined>(null);
  useLayoutEffect(() => {
    const previous = previousDeleteId.current;
    previousDeleteId.current = deleteId;
    if (!historyOpen) return;
    if (deleteId) {
      // Confirm only deletion in a dialog; browsing leaves the conversation visible.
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
  const freshRows = new Map(newInHistory.map((thread) => [thread.id, thread]));
  const historyItems = [...new Map([...newInHistory, ...(history.data?.items ?? []), ...(olderHistory?.items ?? [])]
    .filter((thread) => !removedHistoryIds.has(thread.id))
    .map((thread) => [thread.id, freshRows.get(thread.id) ?? thread])).values()];
  const placeInHistory = (thread: AssistantThread) => {
    setNewInHistory((rows) => [thread, ...rows.filter((row) => row.id !== thread.id)]);
  };
  const nextHistoryCursor = olderHistory ? olderHistory.nextCursor : history.data?.nextCursor;
  const search = historyQueryKey(historySearch);
  const matches = (thread: AssistantThread) => !search || historyQueryKey(`${historyTitle(thread)}
${thread.lastText}`).includes(search);
  const visibleHistory = historyItems.filter(matches);
  const closeHistory = (focus = true) => {
    historyGeneration.current++;
    olderBusy.current = false;
    focusAfterHistory.current = focus;
    setHistoryOpen(false);
    setDeleteId(null);
  };
  useLayoutEffect(() => {
    if (historyOpen) dockHeading.current?.focus({ preventScroll: true });
    else if (!historyOpen && focusAfterHistory.current) {
      focusAfterHistory.current = false;
      historyTrigger.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    }
  }, [historyOpen, docked]);
  const showHistory = () => {
    setHistoryVersion(++historyGeneration.current);
    setOlderHistory(undefined);
    setOlderError('');
    setOlderPending(false);
    olderBusy.current = false;
    setHistorySearch('');
    setNewInHistory([]);
    setRemovedHistoryIds(new Set());
    setHistoryOpen(true);
  };
  const loadOlderHistory = async () => {
    if (!nextHistoryCursor || olderBusy.current) return;
    olderBusy.current = true;
    const generation = historyGeneration.current;
    setOlderPending(true);
    setOlderError('');
    try {
      const page = await api.listAssistantHistory(nextHistoryCursor);
      if (historyGeneration.current !== generation) return;
      if (moreHistory.current?.contains(document.activeElement)) {
        const knownIds = new Set(historyItems.map((thread) => thread.id));
        nextHistoryFocus.current = page.items.find((thread) => matches(thread) && !knownIds.has(thread.id) && !removedHistoryIds.has(thread.id))?.id
          ?? (!page.nextCursor ? visibleHistory.at(-1)?.id ?? null : null);
      }
      setOlderHistory((current) => ({ items: [...(current?.items ?? []), ...page.items], nextCursor: page.nextCursor }));
    } catch (reason) {
      if (historyGeneration.current === generation) {
        setOlderError(reason instanceof ApiError ? reason.message : 'Не удалось загрузить старые разговоры.');
      }
    } finally {
      if (historyGeneration.current === generation) { olderBusy.current = false; setOlderPending(false); }
    }
  };
  useLayoutEffect(() => {
    const id = nextHistoryFocus.current;
    nextHistoryFocus.current = null;
    if (!historyOpen) return;
    if (!id) {
      if (!nextHistoryCursor && moreHistory.current?.contains(document.activeElement)) historyActions.current?.querySelector<HTMLButtonElement>('button')?.focus();
      return;
    }
    const row = Array.from(historyList.current?.children ?? []).find((item) => (item as HTMLElement).dataset.threadId === id);
    row?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [olderHistory, historyOpen, nextHistoryCursor]);
  const scroller = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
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
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    followLatest.current = true;
    node.scrollTop = node.scrollHeight;
  }, [threadId, messages.length, send.pending, photoBusy, pollError]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const track = () => { followLatest.current = node.scrollHeight - node.clientHeight - node.scrollTop < 24; };
    const observer = new ResizeObserver(() => {
      if (followLatest.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    node.addEventListener('scroll', track, { passive: true });
    return () => { observer.disconnect(); node.removeEventListener('scroll', track); };
  }, []);
  // The header, scroll area and composer occupy distinct grid rows. On
  // mobile, a keyboard can reduce the visual viewport without resizing that
  // grid's layout viewport. Reserve only the actually obscured space.
  useEffect(() => {
    const input = composer.current?.querySelector('textarea');
    const main = input?.closest<HTMLElement>('.tg-main');
    const viewport = window.visualViewport;
    if (!input || !main || !viewport) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const mobile = window.matchMedia('(max-width: 760px)').matches;
        const inset = mobile && viewport.scale === 1 && document.activeElement === input
          ? Math.max(0, main.getBoundingClientRect().bottom - viewport.offsetTop - viewport.height)
          : 0;
        main.style.setProperty('--assistant-keyboard-offset', `${inset}px`);
        main.classList.toggle('as-keyboard-open', inset > 60);
      });
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    input.addEventListener('focus', update);
    input.addEventListener('blur', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      input.removeEventListener('focus', update);
      input.removeEventListener('blur', update);
      main.style.removeProperty('--assistant-keyboard-offset');
      main.classList.remove('as-keyboard-open');
    };
  }, []);
  useLayoutEffect(() => {
    const input = composer.current?.querySelector('textarea');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
  }, [text, status.data?.photo]);
  const submit = async () => {
    const value = text.trim();
    if (!value || tooLong || !threadId || open.pending || remove.pending || send.pending || photoBusy) return;
    // Keep the next question editable; a failed send must never overwrite it.
    setDraft({ text: other, other: '' });
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: value, at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    const result = await send.run(value);
    failedQuestion.current = result ? null : value;
    if (result) {
      setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-')), ...result.messages]);
      if (result.thread && historyOpen) placeInHistory(result.thread);
    } else {
      setMessages((prev) => prev.filter((m) => !m.id.startsWith('local-')));
      setDraft(current => current.text ? { text: current.text, other: text } : { text, other: '' });
    }
  };
  const pick = (file?: File) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !status.data?.photo || !threadId || open.pending || remove.pending || photoBusy || send.pending) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setFileError('Выберите фото JPG, PNG или WebP до 8 МБ.'); return;
    }
    photo.reset();
    photoRequestKey.current = crypto.randomUUID();
    setFileError('');
    setSelectedFile(file);
  };
  const sendPhoto = async (file: File, caption: string) => {
    if (!threadId || !photoRequestKey.current || open.pending || remove.pending || photoBusy || send.pending || [...caption].length > 500) return false;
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
    setOpeningSelection(id ?? 'new');
    const detail = await load(needsFreshThread.current && !id ? 'new' : action, id);
    setOpeningSelection(null);
    if (!detail) return;
    if (threadId !== detail.thread.id) {
      if (threadId && !needsFreshThread.current && (text || other)) drafts.current.set(threadId, { text, other });
      resetComposer(drafts.current.get(detail.thread.id));
      drafts.current.delete(detail.thread.id);
    }
    needsFreshThread.current = false;
    display(detail);
    if (historyOpen && docked) {
      if (!id) {
        setHistorySearch('');
        placeInHistory(detail.thread);
      }
    } else if (historyOpen) {
      closeHistory(false);
      requestAnimationFrame(() => chatHeading.current?.focus({ preventScroll: true }));
    }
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
  const locked = open.pending || remove.pending || send.pending || photoBusy;
  const canCloseHistory = !remove.pending && !open.pending;
  const dismissHistory = () => {
    if (!canCloseHistory) return;
    if (deleteId) {
      setDeleteId(null);
      remove.reset();
    } else {
      closeHistory();
    }
  };
  useEffect(() => {
    if (!historyOpen || deleteId || !canCloseHistory) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !(event.target instanceof Node) || !dock.current?.contains(event.target)) return;
      event.preventDefault();
      historyGeneration.current++;
      olderBusy.current = false;
      focusAfterHistory.current = true;
      setHistoryOpen(false);
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [historyOpen, deleteId, canCloseHistory]);
  const historyBody = <>
    <div className="as-history-controls">
      <div className="as-history-new" ref={historyActions}>
        <Button className="as-history-new-button" variant="line" size="s" icon="plus" aria-label="Новый разговор" loading={open.pending && openingSelection === 'new'} disabled={locked} onClick={() => void chooseThread('new')}><span>Новый</span></Button>
      </div>
      {(historyItems.length > 0 || search) && <div ref={filterInput} className="as-history-filter">
        <SearchField value={historySearch} onChange={(value) => {
          setHistorySearch(value);
          if (!value) filterInput.current?.querySelector('input')?.focus();
        }} label="Поиск по истории" placeholder="Поиск" />
      </div>}
      <p className="as-history-note">В истории остаётся текст разбора, без фото задания.</p>
    </div>
    <div className="as-history-scroll" aria-busy={history.loading || open.pending}>
      {history.error && <div className="as-history-state">
        <FormError error={history.error} />
        <Button variant="line" onClick={history.reload}>Повторить загрузку истории</Button>
      </div>}
      {open.error && <div className="as-history-state">
        <FormError error={open.error} />
        <Button variant="line" onClick={() => void chooseThread(lastOpenAction.current.action, lastOpenAction.current.id)}>Повторить открытие разговора</Button>
      </div>}
      {history.loading && !historyItems.length && <div className="as-history-loading">
        <output className="trk-sr">Загружаем историю…</output>
        {[0, 1, 2].map((row) => <Skeleton key={row} height={58} radius={18} />)}
      </div>}
      {!history.loading && !history.error && !historyItems.length && <div className="as-history-state">
        <span className="as-history-state-icon" aria-hidden="true"><Icon name="chat" size={20} /></span>
        <b>Пока нет сохранённых разговоров.</b>
        <span>Начните новый, чтобы вернуться к нему позже.</span>
      </div>}
      {search && !history.error && historyItems.length > 0 && !visibleHistory.length && <div className="as-history-state">
        <span className="as-history-state-icon" aria-hidden="true"><Icon name="search" size={20} /></span>
        <output>{nextHistoryCursor ? 'Совпадений среди загруженных разговоров нет.' : 'Ничего не найдено.'}</output>
        {nextHistoryCursor && <span>Загрузите старые разговоры или измените запрос.</span>}
        <Button variant="line" onClick={() => { setHistorySearch(''); filterInput.current?.querySelector('input')?.focus(); }}>Сбросить поиск</Button>
      </div>}
      <ul className="as-history-list" aria-label="Сохранённые разговоры" ref={historyList}>
        {visibleHistory.map((thread) => {
          const active = thread.id === threadId;
          const title = historyTitle(thread);
          const preview = thread.lastText.trim();
          return <li key={thread.id} data-thread-id={thread.id} aria-current={active ? 'true' : undefined}>
            <button type="button" className="as-history-select" aria-label={title} aria-busy={openingSelection === thread.id || undefined} disabled={locked}
              onClick={() => { if (!active || open.error) void chooseThread(undefined, thread.id); else if (!docked) dismissHistory(); }}>
              <span className="as-history-row-top"><b title={title}>{title}</b><HistoryDate value={thread.updatedAt} /></span>
              <span className="as-history-row-bottom">
                {preview && preview !== title && <span className="as-history-preview">{preview}</span>}
                {openingSelection === thread.id && <span className="as-history-current">Открываем…</span>}
                {active && <span aria-hidden="true" className="as-history-current">Текущий</span>}
              </span>
            </button>
            <IconButton icon="trash" className="as-history-remove" label={active ? 'Удалить текущий разговор' : `Удалить: ${title}`} disabled={locked} onClick={() => { remove.reset(); setDeleteId(thread.id); }} />
          </li>;
        })}
      </ul>
      {nextHistoryCursor && <div className="as-history-more" ref={moreHistory}>
        <FormError error={olderError} />
        <Button block variant="line" aria-disabled={olderPending} onClick={() => void loadOlderHistory()}>
          {olderPending ? 'Загружаем старые разговоры…' : olderError ? 'Повторить загрузку старых разговоров' : 'Показать старые разговоры'}
        </Button>
        {search && <p className="as-history-note">Поиск только по загруженной истории.</p>}
      </div>}
    </div>
  </>;
  const renderHistory = (inline: boolean) => (
    <aside id={panelId} ref={dock} className={`as-history-pane${inline ? ' is-inline' : ''}`} aria-labelledby={historyTitleId}>
      <header className="as-history-head">
        <h2 id={historyTitleId} ref={dockHeading} tabIndex={-1} aria-label="История ИИ-помощника">История чатов</h2>
        <IconButton icon="x" label="Закрыть историю" onClick={dismissHistory} disabled={!canCloseHistory} />
      </header>
      <div className="as-history-body">{historyBody}</div>
    </aside>
  );
  const deleteThread = historyItems.find((item) => item.id === deleteId);
  const deleteBody = <>
    <p className="as-delete-title">{deleteThread && historyTitle(deleteThread)}</p>
    <p>Сообщения и временное фото этого разговора будут удалены. Уже опубликованные заявки останутся.</p>
    <FormError error={remove.error} />
    <div className="as-actions" ref={deleteActions}>
      <Button className="as-delete-cancel" variant="line" disabled={remove.pending || open.pending} onClick={() => setDeleteId(null)}>Отмена</Button>
      <Button variant="danger" loading={remove.pending || open.pending} onClick={() => void confirmDelete()}>Удалить разговор</Button>
    </div>
  </>;
  return (
    <div className={`as-workspace-grid${docked && historyOpen ? ' with-history' : ''}`}>
      <div className={`as-conversation${historyOpen && !docked ? ' with-inline-history' : ''}`}>
        <header className="tg-head as-head">
          <div className="tg-peer"><div className="tg-head-text"><h1 ref={chatHeading} tabIndex={-1}>ИИ-помощник</h1><small className="as-online">Разбор заданий и подбор репетиторов</small></div></div>
          <div className="as-head-actions">
            <IconButton icon="plus" label="Начать новый разговор" disabled={locked} onClick={() => void chooseThread('new')} />
            <div className="as-history-trigger" ref={historyTrigger}>
              <button type="button" className="trk-iconbtn trk-round" aria-label="История разговоров с ИИ-помощником"
                aria-expanded={historyOpen} aria-controls={historyOpen ? panelId : undefined}
                disabled={locked} onClick={historyOpen ? dismissHistory : showHistory}><Icon name="clock" /></button>
            </div>
          </div>
        </header>

        {historyOpen && !docked && renderHistory(true)}
        <div className="tg-thread as-thread" ref={scroller} aria-live="polite">
          {open.error && !historyOpen && (
            <div className="tg-note">
              <FormError error={open.error} />
              <Button variant="line" onClick={() => void chooseThread(lastOpenAction.current.action, lastOpenAction.current.id)}>Открыть разговор ещё раз</Button>
            </div>
          )}
          {open.pending && messages.length === 0 && <p className="muted tg-note">Открываем разговор…</p>}
          {messages.map((m) => <Bubble key={m.id} message={m} />)}
          {threadId && messages.length === 1 && !text && !locked && (
            <fieldset className="sky-prompts" aria-label="Начать вопрос">
              {['Объясни по шагам, как ', 'Проверь моё решение: ', 'Подбери репетитора по '].map(prompt => (
                <button key={prompt} type="button" onClick={() => {
                  setText(prompt);
                  composer.current?.querySelector('textarea')?.focus();
                }}>{prompt.trim()}…</button>
              ))}
            </fieldset>
          )}
          {messages.at(-1)?.needsSubject && !locked && <div className="as-subject-pick">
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
          {other && <Button type="button" variant="line" disabled={open.pending || remove.pending} onClick={() => {
            setDraft({ text: other, other: text });
            composer.current?.querySelector('textarea')?.focus();
          }}>Другой черновик</Button>}
          <div className={`tg-compose-row${text.trim() ? ' has-draft' : ''}${!status.data?.photo ? ' as-no-photo' : ''}`}>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="trk-sr" tabIndex={-1} aria-hidden="true" disabled={!status.data?.photo} onChange={(e) => pick(e.target.files?.[0])} />
            {status.data?.photo && <IconButton className="tg-attach" icon="attach" label="Прикрепить фото задания" disabled={!threadId || locked} onClick={() => fileInput.current?.click()} />}
            <textarea rows={1} readOnly={open.pending || remove.pending} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
              aria-invalid={tooLong || undefined} aria-describedby={showCounter ? 'assistant-counter' : undefined}
              aria-label="Сообщение ИИ-помощнику" placeholder="Задайте вопрос" className="tg-input" />
            <IconButton type="submit" className="tg-send" icon="arrow-up" label="Отправить" disabled={!length || tooLong || locked || !threadId} />
          </div>
          {showCounter && <div id="assistant-counter" className="as-counter">
            {tooLong && <strong role="alert">Сократите вопрос.</strong>} {length} / {MESSAGE_LIMIT}
          </div>}
          {status.data && !status.data.photo && <p className="muted tg-note">Фото недоступны. <Link to="/learn">Разборы заданий</Link></p>}
          {status.error && <p className="muted tg-note">Не удалось проверить доступность фото. <Button type="button" variant="line" onClick={status.reload}>Проверить ещё раз</Button></p>}
        </form>
        {selectedFile && status.data?.photo && <PhotoReview file={selectedFile} status={status.data} caption={text} onCaption={setText} error={photo.error}
          onClose={() => setSelectedFile(null)} onSend={sendPhoto} />}
      </div>
      {docked && historyOpen && renderHistory(false)}
      <Modal open={historyOpen && Boolean(deleteId)}
        dismissible={canCloseHistory} onClose={dismissHistory}
        className="as-history-dialog as-history-confirm"
        title="Удалить разговор?">
        {deleteBody}
      </Modal>
    </div>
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
