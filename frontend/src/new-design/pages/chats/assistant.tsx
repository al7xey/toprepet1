import {DifficultTopics} from '../../ui/difficult-topics';
import {HumanStudyHelp,type HelpChoice} from '../../ui/human-study-help';
import { StudyActions } from '../../ui/study-actions';
import { homeQuery } from '../../lib/home-query';
import { readAssistantResume, storeAssistantResume } from '../../lib/assistant-resume';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { subjects } from '../../../entities/lesson';
import { api } from '../../api';
import { ApiError } from '../../api/contract';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import type { AssistantMessage, AssistantSource, AssistantThread, AssistantThreadDetail } from '../../api/types';
import { chatClock,chatDate,chatFullTime } from '../../lib/chat-date';
import { BackLink, BrandMark, Button, FormError, Icon, IconButton, Modal, SearchField, SelectField, Skeleton, TutorCard } from '../../ui';
import { PhotoReview } from './assistant-photo';

import './assistant-history.css';
import './assistant-material.css';
import './chat-entry.css';

import { ASSISTANT_MESSAGE_LIMIT as MESSAGE_LIMIT, textLength } from '../../lib/request-limits';
const SOURCE_LABEL: Record<AssistantSource, string> = {
  gigachat: 'Ответ составила нейросеть GigaChat',
  rules: 'Ответ по правилам сайта',
  template: 'Шаблон без нейросети',
};
const SUBJECT_OPTIONS = [{ value: '', label: 'Выберите предмет' }, ...subjects.filter((s) => s !== 'Другой предмет')];
const historyQueryKey = (text: string) => text.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
const historyTitle = (thread: AssistantThread) => !thread.title.trim() || thread.title === 'Новый подбор' ? 'Разговор без вопроса' : thread.title;
function HistoryDate({ value, zone }: { value:string;zone?:string }) {
  if(!Number.isFinite(new Date(value).getTime()))return null;
  return <time dateTime={value} title={chatFullTime(value,zone)}>{chatDate(value,zone)}</time>;
}

/** Подпись под черновиком плана занятия: показываем, составил ли его ИИ или это шаблон. */
export function SourceNote({ source }: { source: AssistantSource | null }) {
  return source ? <span className="as-source">{SOURCE_LABEL[source]}</span> : null;
}

/** Тот же знак TopRepet, что в меню сайта. */
export function AiAvatar({ size = 40 }: { size?: number }) {
  return <BrandMark size={size} className="as-avatar" />;
}

function Bubble({ message, zone }: { message: AssistantMessage;zone?:string }) {
  const mine = message.role === 'user';
  return (
    <div className={`tg-fragment as-item ${mine ? 'out' : 'in'}`}>
      <div className={`tg-msg ${mine ? 'out' : 'in'}`}>
        <div className="tg-message-body">
          <span className="trk-sr">{mine ? 'Вы: ' : 'ИИ-помощник: '}</span>
          <span className="tg-text">{mine ? message.text : message.text.replace(/^Привет! Я Ai-репет\./, 'Привет! Я ИИ-помощник.')}</span>
          <small><time dateTime={message.at} title={chatFullTime(message.at,zone)}>{chatClock(message.at,zone)}</time></small>
        </div>
      </div>

      {message.tutors.length > 0 && (
        <ul className="as-matches" aria-label="Подобранные репетиторы">
          {message.tutors.map(({ tutor, reasons }) => (
            <li key={tutor.id} className="as-match">
              <TutorCard tutor={tutor} compact />
              <ul className="as-reasons">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              <div className="as-actions">
                <Button to={`/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`} variant="line" size="s">Написать</Button>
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
type PanelMode = { compact?: boolean; latest?: string; onChangeHistory?: () => void };
export function AssistantPanel(props: PanelMode = {}) {
  const { user } = useSession();
  return <AssistantConversation key={user?.id ?? 'assistant-unavailable'} owner={user?.id ?? ''} zone={user?.timezone} {...props} />;
}

function AssistantConversation({ owner, zone, compact = false, latest, onChangeHistory }: { owner: string;zone?:string } & PanelMode) {
  const location = useLocation();
  const { state } = location;
  const navigate = useNavigate();
  // Only a deliberate opening from the overview resumes a stored draft;
  // deep links and imported study/guest questions keep their own context.
  const importedQuestion = homeQuery(state);
  const [resume] = useState(() => (compact || state?.resumeAssistant === true) && owner ? readAssistantResume(owner) : undefined);
  const [initialThread] = useState(() => importedQuestion ? undefined : state?.resumeAssistant === true && typeof state?.assistantThreadId === 'string' && (!state.assistantOwner || state.assistantOwner === owner) ? state.assistantThreadId : resume?.threadId || latest);
  // Expanding a never-sent compact chat must not create an empty server thread.
  const allowUnstarted = compact || (state?.resumeAssistant === true && !initialThread && !homeQuery(state));
  const initialDraft = importedQuestion ? {text:importedQuestion, other:resume?.drafts.get('')?.text ?? ''} : resume?.drafts.get(initialThread ?? '') ?? (!initialThread ? resume?.drafts.get('') : undefined);
  const initialPhoto = !importedQuestion && (initialThread ?? '') === resume?.threadId ? resume : undefined;
  // Only the study index is a valid return target for the study entry.
  const studySearch: unknown = state?.studySearch;
  const studyBack = typeof studySearch === 'string' && (studySearch === '' || studySearch.startsWith('?')) ? '/learn' + studySearch : null;
  const [help,setHelp]=useState<Record<string,HelpChoice>>({});
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [openingSelection, setOpeningSelection] = useState<string | null>(null);
  const status = useQuery('assistant-status', () => api.assistantStatus());
  const [{ text, other }, setDraft] = useState(() => initialDraft ?? { text: homeQuery(state), other: '' });
  const setText = (value: string) => setDraft(current => ({ ...current, text: value }));
  const insertText = (value: string) => setDraft(current => ({
    ...current, text: current.text.trim() ? current.text + '\n' + value : value,
  }));
  // Unsent questions stay in memory only, and never follow a student into another task.
  const drafts = useRef(new Map<string, { text: string; other: string }>(resume?.drafts));
  const needsFreshThread = useRef(false);
  const matchedExample = status.data ? !status.data.ai && status.data.matching : api.mode === 'mock';
  const example = matchedExample ? 'Ищу репетитора по математике' : 'Как найти процент от числа?';
  const length = textLength(text.trim());
  const tooLong = length > MESSAGE_LIMIT;
  const showCounter = length >= MESSAGE_LIMIT - 100;
  const [selectedFile, setSelectedFile] = useState<File | null>(initialPhoto?.photo ?? null);
  const [fileError, setFileError] = useState('');
  const photoRequestKey = useRef<string | null>(initialPhoto?.photoKey ?? null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wideHistory, setWideHistory] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia('(min-width: 1100px)');
    const update = () => setWideHistory(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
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
  const visibleHistoryAction = () => [...(dock.current?.querySelectorAll<HTMLButtonElement>('.as-history-create') ?? [])]
    .find((button) => button.getClientRects().length > 0);
  const previousDeleteId = useRef<string | null | undefined>(null);
  useLayoutEffect(() => {
    const previous = previousDeleteId.current;
    previousDeleteId.current = deleteId;
    if (!historyOpen) return;
    if (deleteId) {
      // Confirm deletion in a dialog over the dedicated history view.
      deleteActions.current?.querySelector<HTMLButtonElement>('.as-delete-cancel')?.focus();
    } else if (previous !== null) {
      const row = [...(historyList.current?.children ?? [])].find(
        (item) => item instanceof HTMLElement && item.dataset.threadId === previous,
      );
      const button = row?.querySelector<HTMLButtonElement>('.as-history-remove');
      const fallback = visibleHistoryAction();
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
  const matches = (thread: AssistantThread) => !search || search.split(/\s+/).every(word => historyQueryKey(`${historyTitle(thread)}
${thread.lastText}`).includes(word));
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
  }, [historyOpen]);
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
      if (!nextHistoryCursor && moreHistory.current?.contains(document.activeElement)) visibleHistoryAction()?.focus();
      return;
    }
    const row = Array.from(historyList.current?.children ?? []).find((item) => (item as HTMLElement).dataset.threadId === id);
    row?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [olderHistory, historyOpen, nextHistoryCursor]);
  const scroller = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  // A fresh conversation has only its welcome message and suggested actions.
  // It is a start screen, not an existing transcript to scroll to the end of.
  const welcomeOnly=messages.length===1&&messages[0]?.role==='assistant';
  const welcomeOnlyRef=useRef(welcomeOnly);
  useLayoutEffect(()=>{welcomeOnlyRef.current=welcomeOnly;},[welcomeOnly]);
  const composer = useRef<HTMLFormElement>(null);
  const open = useMutation(async (action?: 'new', id?: string) => {
    if (action === 'new') return api.createAssistantThread();
    if (id) return api.getAssistantThread(id);
    const list = await api.listAssistantThreads();
    return list[0] ? api.getAssistantThread(list[0].id) : api.createAssistantThread();
  });
  const remove = useMutation(async (id: string) => { await api.deleteAssistantThread(id); return true; });
  const failedQuestion = useRef<string | null>(null);
  const send = useMutation((id: string, value: string) => api.sendAssistantMessage(id, value));
  const photo = useMutation((id: string, file: File, caption: string, key: string) => api.sendAssistantPhoto(id, file, caption || undefined, key));
  const [jobId, setJobId] = useState<string | null>(null);
  const [pollError, setPollError] = useState(false);
  const maxPolls = Math.ceil(((status.data?.photoMaxAgeSeconds ?? 900) + 60) / 4) + 10;
  const photoBusy = photo.pending || jobId !== null;
  const fileInput = useRef<HTMLInputElement>(null);
  const load = open.run;
  const display = (detail: AssistantThreadDetail) => {
    setHelp(old=>({...old,[detail.thread.id]:detail.thread.humanHelp??'idle'}));
    setThreadId(detail.thread.id);
    setMessages(detail.messages);
    setJobId(detail.pendingPhotoId ?? null);
    setPollError(false);
  };
  // Once a real conversation is opened, identify it in this browser history
  // entry. The in-memory draft map cannot survive a reload; its absence must
  // not turn a previously opened conversation back into a new empty one.
  // Persist only the account-scoped thread ID, never message or photo data.
  useLayoutEffect(() => {
    if (compact || !threadId || !owner) return;
    if (state?.resumeAssistant === true && state.assistantThreadId === threadId && state.assistantOwner === owner && !homeQuery(state)) return;
    void navigate({pathname:location.pathname,search:location.search,hash:location.hash}, {
      replace:true,preventScrollReset:true,state:{...state,resumeAssistant:true,assistantThreadId:threadId,assistantOwner:owner,homeQuery:undefined},
    });
  }, [compact,threadId,owner,state,navigate,location.pathname,location.search,location.hash]);
  // Remember unsent data in this authenticated tab only; server messages
  // themselves remain authoritative and are always fetched again.
  useLayoutEffect(() => {
    if (!owner || (!threadId && (!allowUnstarted || initialThread))) return;
    // The active draft is represented by state, never a stale copy in the
    // inactive-thread map (clearing it must not resurrect it on thread changes).
    const key = threadId ?? '';
    drafts.current.delete(key);
    if (threadId) drafts.current.delete('');
    const saved = new Map(drafts.current);
    if (text || other) saved.set(key, { text, other }); else saved.delete(key);
    storeAssistantResume(owner, { threadId: key, drafts: saved, photo: selectedFile, photoKey: selectedFile ? photoRequestKey.current : null });
  }, [owner, threadId, text, other, selectedFile, allowUnstarted, initialThread]);
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    if (allowUnstarted && !initialThread) return; // Opening a tab must never create a conversation.
    const action = homeQuery(state) ? 'new' : undefined;
    lastOpenAction.current = { action, id: initialThread };
    void load(action, initialThread).then((detail) => { if (detail) display(detail); });
  }, [load, state, initialThread, allowUnstarted]);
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
    followLatest.current = !welcomeOnlyRef.current;
    node.scrollTop = welcomeOnlyRef.current ? 0 : node.scrollHeight;
  }, [threadId]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node && followLatest.current && !welcomeOnlyRef.current) node.scrollTop = node.scrollHeight;
  }, [messages.length, send.pending, photoBusy, pollError]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const track = () => { followLatest.current = node.scrollHeight - node.clientHeight - node.scrollTop < 24; };
    const observer = new ResizeObserver(() => {
      if (followLatest.current && !welcomeOnlyRef.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    node.addEventListener('scroll', track, { passive: true });
    return () => { observer.disconnect(); node.removeEventListener('scroll', track); };
  }, []);
  // The header, scroll area and composer occupy distinct grid rows. On
  // mobile, a keyboard can reduce the visual viewport without resizing that
  // grid's layout viewport. Reserve only the actually obscured space for
  // either the composer or the search field in the dedicated history view.
  useEffect(() => {
    const main = composer.current?.closest<HTMLElement>('.tg-main');
    const viewport = window.visualViewport;
    if (!main || !viewport) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const mobile = window.matchMedia('(max-width: 760px), (pointer: coarse) and (hover: none)').matches;
        const active = document.activeElement;
        const editing = active === composer.current?.querySelector('textarea') ||
          active === composer.current?.querySelector('.as-topics input[type=text]') ||
          active === filterInput.current?.querySelector('input');
        const inset = mobile && viewport.scale === 1 && editing
          ? Math.max(0, main.getBoundingClientRect().bottom - viewport.offsetTop - viewport.height)
          : 0;
        main.style.setProperty('--assistant-keyboard-offset', `${inset}px`);
        main.classList.toggle('as-keyboard-open', inset > 60);
      });
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    main.addEventListener('focusin', update);
    main.addEventListener('focusout', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      main.removeEventListener('focusin', update);
      main.removeEventListener('focusout', update);
      main.style.removeProperty('--assistant-keyboard-offset');
      main.classList.remove('as-keyboard-open');
    };
  }, []);
  useLayoutEffect(() => {
    const input = composer.current?.querySelector('textarea');
    if (!input || (historyOpen && !wideHistory)) return;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
  }, [text, status.data?.photo, historyOpen, wideHistory]);
  const ensureThread = async () => {
    if (threadId) return threadId;
    if (!allowUnstarted || open.error) return null;
    lastOpenAction.current = { action: 'new' };
    const detail = await load('new');
    if (!detail) return null;
    display(detail);
    return detail.thread.id;
  };
  const submitting = useRef(false);
  const submit = async () => {
    const value = text.trim();
    if (!value || tooLong || open.error || submitting.current || open.pending || remove.pending || send.pending || photoBusy) return;
    if (document.activeElement?.classList.contains('tg-send')) composer.current?.querySelector('textarea')?.focus({ preventScroll: true });
    submitting.current = true;
    try {
      const id = await ensureThread();
      if (!id) return;
      followLatest.current = true;
      // Keep the next question editable; a failed send must never overwrite it.
      setDraft(current => current.text === text ? { text: current.other, other: '' } : current);
      setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: value, at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
      const result = await send.run(id, value);
      failedQuestion.current = result ? null : value;
      if (result) {
        setMessages((prev) => [...prev.filter((m) => !m.id.startsWith('local-')), ...result.messages]);
        onChangeHistory?.();
        if (result.thread && historyOpen) placeInHistory(result.thread);
      } else {
        setMessages((prev) => prev.filter((m) => !m.id.startsWith('local-')));
        setDraft(current => current.text ? { text: current.text, other: text } : { text, other: '' });
      }
    } finally { submitting.current = false; }
  };
  const pick = (file?: File) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !status.data?.photo || (!threadId && !allowUnstarted) || open.pending || remove.pending || photoBusy || send.pending) return;
    if (!(file.type ? ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) : /\.(?:jpe?g|png|webp)$/i.test(file.name))) {
      setFileError('Формат файла не поддерживается. Выберите JPG, PNG или WebP.'); return;
    }
    if (!file.size) {setFileError('Файл пуст. Выберите другое фото.');return;}
    if (file.size > 8 * 1024 * 1024) {
      setFileError('Фото больше 8 МБ. Уменьшите его размер или выберите другое.'); return;
    }
    photo.reset();
    photoRequestKey.current = crypto.randomUUID();
    setFileError('');
    setSelectedFile(file);
  };
  const sendPhoto = async (file: File, caption: string) => {
    if ((!threadId && !allowUnstarted) || !photoRequestKey.current || open.pending || remove.pending || photoBusy || send.pending || [...caption].length > 500) return false;
    const id = await ensureThread();
    if (!id) return false;
    const result = await photo.run(id, file, caption, photoRequestKey.current);
    if (!result) return false;
    onChangeHistory?.();
    // Only the accepted caption supersedes the failed text, not an unrelated pending draft.
    if (failedQuestion.current === caption) {
      failedQuestion.current = null;
      send.reset();
    }
    followLatest.current=true;
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: 'user', text: caption ? `Фото задания. ${caption}` : 'Фото задания', at: new Date().toISOString(), source: null, tutors: [], draft: null }]);
    setText('');
    setSelectedFile(null);
    setJobId(result.id);
    return true;
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) { event.preventDefault(); void submit(); } };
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
  const chooseThread = async (action?: 'new', id?: string, keepHistory = false) => {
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
    if (historyOpen) {
      if (!historyItems.some(thread => thread.id === detail.thread.id)) placeInHistory(detail.thread);
      if (action === 'new') setHistorySearch('');
      if (!keepHistory && !window.matchMedia('(min-width: 1100px)').matches) {
        closeHistory(false);
        requestAnimationFrame(() => chatHeading.current?.focus({ preventScroll: true }));
      } else if (!keepHistory) {
        // A disabled row can lose focus during its request. Restore a usable
        // control in the dock rather than forcing focus into the composer.
        requestAnimationFrame(() => {
          if (!dock.current || document.activeElement !== document.body) return;
          const row = [...(historyList.current?.children ?? [])].find(
            item => (item as HTMLElement).dataset.threadId === detail.thread.id,
          );
          (row?.querySelector<HTMLButtonElement>('button') ?? visibleHistoryAction())?.focus({ preventScroll: true });
        });
      }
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
      await chooseThread('new', undefined, true);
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
      <div className="as-history-new">
        <Button className="as-history-new-button as-history-create" variant="line" size="s" loading={open.pending && openingSelection === 'new'} disabled={locked} onClick={() => void chooseThread('new')}>Новый разговор</Button>
      </div>
      {(historyItems.length > 0 || search) && <div ref={filterInput} className="as-history-filter">
        <SearchField value={historySearch} onChange={(value) => {
          setHistorySearch(value);
          if (!value) filterInput.current?.querySelector('input')?.focus();
        }} label="Поиск по истории" placeholder="Поиск" />
      </div>}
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
              onClick={() => { if (!active || open.error) void chooseThread(undefined, thread.id); else if (!wideHistory) dismissHistory(); }}>
              <span className="as-history-row-top"><b title={title}>{title}</b><HistoryDate value={thread.updatedAt} zone={zone} /></span>
              <span className="as-history-row-bottom">
                {preview && preview !== title && <span className="as-history-preview">{preview}</span>}
                {openingSelection === thread.id && <span className="as-history-current">Открываем…</span>}
                {active && <span aria-hidden="true" className="as-history-current as-history-active-label">Текущий</span>}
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
  const historyView = (
    <aside id={panelId} ref={dock} className="as-history-pane" aria-labelledby={historyTitleId}>
      <header className="as-history-head">
        <IconButton icon="back" label="Закрыть историю" className="trk-back" onClick={dismissHistory} disabled={!canCloseHistory} />
        <h2 id={historyTitleId} ref={dockHeading} tabIndex={-1} aria-label="История ИИ-помощника">История чатов</h2>
        <div className="as-history-add" aria-busy={open.pending && openingSelection === 'new'}>
          <IconButton icon="plus" label="Новый разговор" className="as-history-create" disabled={locked} onClick={() => void chooseThread('new')} />
        </div>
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
    <div className={`as-workspace-grid${historyOpen && wideHistory ? ' as-workspace-docked' : ''}`}>
      <div className="as-conversation" hidden={historyOpen && !wideHistory}>
        <header className="tg-head as-head">
          <div className="tg-peer">
            {compact ? null : studyBack ? <BackLink to={studyBack}>К разборам заданий</BackLink> : <IconButton icon="back" to="/me/assistant" label="Назад" className="trk-back" disabled={send.pending || photo.pending || remove.pending} />}
            <div className="tg-head-text">
              {compact ? <h2>Учебный чат</h2> : <h1 ref={chatHeading} tabIndex={-1}>ИИ-помощник</h1>}
            </div>
          </div>
          <div className="as-head-actions">
            {compact ? <Button variant="line" size="s" aria-label="Развернуть чат" className="as-expand" to="/me/chats/assistant" state={{ resumeAssistant: true }} disabled={open.pending || send.pending || photo.pending || remove.pending}>Развернуть</Button> : <>
            {messages.some(m => m.role === 'user') && <IconButton icon="plus" label="Начать новый разговор" disabled={locked} onClick={() => void chooseThread('new')} />}
            <div className="as-history-trigger" ref={historyTrigger}>
              <button type="button" className="trk-iconbtn trk-round" aria-label="История разговоров с ИИ-помощником"
                aria-expanded={historyOpen} aria-controls={historyOpen ? panelId : undefined}
                disabled={locked} onClick={historyOpen ? dismissHistory : showHistory}><Icon name="clock" /></button>
            </div>
            </>}
          </div>
        </header>

        <div className="tg-thread as-thread" ref={scroller} role="log" aria-label="Диалог с ИИ-помощником" aria-live="polite">
          {open.error && !historyOpen && (
            <div className="tg-note">
              <FormError error={open.error} />
              <Button variant="line" onClick={() => void chooseThread(lastOpenAction.current.action, lastOpenAction.current.id)}>Открыть разговор ещё раз</Button>
            </div>
          )}
          {open.pending && messages.length === 0 && <p className="muted tg-note">Открываем разговор…</p>}
          {compact && !open.pending && !open.error && messages.length <= 1 && <div className="as-compact-welcome">
            {matchedExample
              ? <span className="as-example-note">Разбор задач недоступен. Можно найти репетитора.</span>
              : <p>С чего начнем?</p>}
            {!text.trim() && <button type="button" className="as-example" onClick={() => { insertText(example); composer.current?.querySelector('textarea')?.focus(); }}>{matchedExample ? 'Найти по математике' : example}</button>}
          </div>}
          {!compact && allowUnstarted && !threadId && !open.pending && !open.error && <div className="tg-fragment as-item in"><div className="tg-msg in"><div className="tg-message-body"><span className="tg-text">{matchedExample ? 'Помогу подобрать репетитора по предмету. Разбор заданий сейчас недоступен.' : 'С чего начнем? Задайте вопрос по заданию или найдите репетитора.'}</span></div></div></div>}
          {(!compact || messages.length > 1) && messages.map((m) => <Bubble key={m.id} zone={zone} message={matchedExample && messages.length === 1 && m.role === 'assistant' ? {...m,text:'Помогу подобрать репетитора по предмету. Разбор заданий сейчас недоступен.'} : m} />)}
          {!compact && !matchedExample && messages.length > 1 && messages.at(-1)?.role === 'assistant' && !text && !locked &&
            <StudyActions draft={value => {
              setText(value);
              composer.current?.querySelector('textarea')?.focus();
            }} />}
          {threadId && api.chooseStudyHelp && !locked && messages.filter(m=>m.completedExplanation).length>=2 &&
            <HumanStudyHelp key={threadId} status={help[threadId]??'idle'} catalog={[...messages].reverse().find(m=>m.subjectCatalogUrl)?.subjectCatalogUrl}
              change={async action=>{const id=threadId;const next=await api.chooseStudyHelp!(id,action);setHelp(old=>({...old,[id]:next.status}));}}/>}
          {!compact && (threadId ? messages.length === 1 : allowUnstarted && !open.error) && !text && !locked && (
            <fieldset className="sky-prompts" aria-label="Начать вопрос">
              {[
                { label: 'Разобрать задачу', prompt: 'Объясни по шагам, как ' },
                { label: 'Проверить решение', prompt: 'Проверь моё решение: ' },
                { label: 'Найти репетитора', prompt: 'Подбери репетитора по ' },
              ].filter(item => !matchedExample || item.label === 'Найти репетитора').map(({ label, prompt }) => (
                <button key={prompt} type="button" onClick={() => {
                  setText(prompt);
                  composer.current?.querySelector('textarea')?.focus();
                }}>{label}</button>
              ))}
            </fieldset>
          )}
          {messages.at(-1)?.needsSubject && !locked && <div className="as-subject-pick">
            <SelectField key={messages.at(-1)?.id} label="Предмет для подбора" options={SUBJECT_OPTIONS} defaultValue="" onChange={(e) => { if (e.target.value) { insertText(e.target.value); composer.current?.querySelector('textarea')?.focus(); } }} />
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
          {!compact && <DifficultTopics guest={false} draft={value=>{insertText(value);composer.current?.querySelector('textarea')?.focus();}}/>}
          {(send.error || fileError) && <FormError error={send.error || fileError} />}
          {send.errorCode === 'daily_answers' && <nav className="study-actions" aria-label="Пока ответы ИИ недоступны">
            <Button to="/learn" variant="line" size="s">К тестам</Button>
            <Button to="/me/chats" variant="line" size="s">К перепискам</Button>
            <Button to="/account/subscription?product=plus" variant="line" size="s">Оформить Plus</Button>
          </nav>}
          {other && <Button type="button" variant="line" disabled={open.pending || remove.pending} onClick={() => {
            setDraft({ text: other, other: text });
            composer.current?.querySelector('textarea')?.focus();
          }}>Другой черновик</Button>}
          <div className={`tg-compose-row${text.trim() ? ' has-draft' : ''} tr-chat-entry${!status.data?.photo ? ' tr-chat-entry--text' : ''}`}>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="trk-sr" tabIndex={-1} aria-hidden="true" disabled={!status.data?.photo} onChange={(e) => pick(e.target.files?.[0])} />
            {status.data?.photo && <IconButton className="tg-attach" icon="plus" label="Прикрепить фото задания" disabled={(!threadId && !allowUnstarted) || !!open.error || locked} onClick={() => fileInput.current?.click()} />}
            <textarea rows={1} readOnly={open.pending || remove.pending} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
              aria-invalid={tooLong || undefined} aria-describedby={showCounter ? 'assistant-counter' : undefined}
              aria-label="Сообщение ИИ-помощнику" placeholder="Задайте вопрос" className="tg-input" onPointerDown={(e) => { e.currentTarget.dataset.pointerEntry = "true"; }} onBlur={(e) => { delete e.currentTarget.dataset.pointerEntry; }} />
            <IconButton type="submit" className="tg-send" icon="send-up" label="Отправить" disabled={!length || tooLong || locked || !!open.error || (!threadId && !allowUnstarted)} />
          </div>
          {showCounter && <div id="assistant-counter" className="as-counter">
            {tooLong && <strong role="alert">Сократите вопрос.</strong>} {length} / {MESSAGE_LIMIT}
          </div>}
          {status.error && <p className="muted tg-note">Не удалось проверить доступность фото. <Button type="button" variant="line" onClick={status.reload}>Проверить ещё раз</Button></p>}
        </form>
        {selectedFile && status.data?.photo && <PhotoReview file={selectedFile} status={status.data} caption={text} onCaption={setText} error={photo.error}
          onClose={() => setSelectedFile(null)} onSend={sendPhoto} />}
      </div>
      {historyOpen && historyView}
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
