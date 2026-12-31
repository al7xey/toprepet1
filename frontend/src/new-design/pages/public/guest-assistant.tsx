import {DifficultTopics} from '../../ui/difficult-topics';
import {HumanStudyHelp} from '../../ui/human-study-help';
import { StudyActions } from '../../ui/study-actions';
import './guest-assistant.css';
import '../chats/chat-entry.css';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api';
import { textLength } from '../../lib/request-limits';
import {chatDate,chatFullTime} from '../../lib/chat-date';
import { BrandMark, Button, ConfirmDialog, Icon, IconButton, Modal, Note, SearchField } from '../../ui';
import {
  EMPTY_GUEST_HISTORY,
  GUEST_MAX_LENGTH,
  GUEST_STORAGE_KEY,
  guestContext,
  guestTitle,
  limitGuestHistory,
  normalGuestAnswer,
  readGuestHistory,
  type GuestHistory,
  type GuestThread,
  type GuestTurn,
} from './guest-assistant-history';

import { cooldownMessage, readCooldown, startCooldown, type GuestCooldown } from './guest-assistant-limit';

const loginHref = '/login?next=%2Fme%2Fchats%2Fassistant';
const EXAMPLES = [
  { icon: 'target', label: 'Проценты от числа', text: 'Как найти процент от числа?' },
  { icon: 'globe', label: 'Английский', text: 'Объясни разницу между Present Simple и Present Continuous на примерах' },
  { icon: 'book', label: 'Информатика', text: 'Объясни цикл for в Python на простом примере' },
  { icon: 'school', label: 'Подготовка к ОГЭ', text: 'С чего начать подготовку к ОГЭ по математике?' },
] as const;
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

type RequestState = { threadId: string; turnId: string };
type FailedRequest = RequestState & { message: string };

export function GuestAssistant({ initialText = '' }: { initialText?: string }) {
  const historyId = useId();
  const logId = useId();
  const [history, setHistory] = useState<GuestHistory>(EMPTY_GUEST_HISTORY);
  const historyRef = useRef(history);
  const [loaded, setLoaded] = useState(false);
  const [localAvailable, setLocalAvailable] = useState(true);
  const localAvailableRef = useRef(true);
  const cachedIds = useRef<Set<string>>(new Set());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({ new: initialText });
  const [recoveredDrafts, setRecoveredDrafts] = useState<Record<string,string[]>>({});
  const [request, setRequest] = useState<RequestState | null>(null);
  const inFlight = useRef<RequestState | null>(null);
  const [cooldown, setCooldown] = useState<GuestCooldown | null>(null);
  const [failure, setFailure] = useState<FailedRequest | null>(null);
  const [deleting, setDeleting] = useState<GuestThread | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const historyTitleRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const historyToggleRef = useRef<HTMLButtonElement>(null);

  function show(next: GuestHistory) {
    historyRef.current = next;
    setHistory(next);
  }

  function setStorageAvailable(available: boolean) {
    localAvailableRef.current = available;
    setLocalAvailable(available);
  }

  useEffect(() => {
    let dispose = false;
    queueMicrotask(() => {
      if (dispose) return;
      try {
        const saved = readGuestHistory(localStorage.getItem(GUEST_STORAGE_KEY));
        cachedIds.current = new Set(saved.threads.map(t => t.id));
        show(initialText ? { ...saved, activeId: null } : saved);
      } catch { setStorageAvailable(false); }
      setCooldown(readCooldown());
      setLoaded(true);
    });
    function onStorage(event: StorageEvent) {
      if (event.key !== GUEST_STORAGE_KEY && event.key !== null) return;
      const synced = readGuestHistory(event.newValue);
      cachedIds.current = new Set(synced.threads.map(t => t.id));
      const activeId = historyRef.current.activeId;
      show({ ...synced, activeId: synced.threads.some(t => t.id === activeId) ? activeId : null });
    }
    window.addEventListener('storage', onStorage);
    return () => { dispose = true; window.removeEventListener('storage', onStorage); };
  }, [initialText]);

  useEffect(() => {
    if (!cooldown) return;
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      if (!cooldown) return;
      const left = cooldown.until - Date.now();
      if (left <= 0) setCooldown(null);
      else timer = setTimeout(check, Math.min(2_147_483_647, left));
    }
    check();
    return () => clearTimeout(timer);
  }, [cooldown]);

  function update(change: (current: GuestHistory) => GuestHistory, requirePersist = false) {
    let source = historyRef.current;
    try {
      if (localAvailableRef.current) {
        const saved = readGuestHistory(localStorage.getItem(GUEST_STORAGE_KEY));
        source = { threads: saved.threads, activeId: source.activeId };
      }
    } catch { setStorageAvailable(false); }
    const next = limitGuestHistory(change(source));
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
      cachedIds.current = new Set(next.threads.map(t => t.id));
      setStorageAvailable(true);
    } catch {
      setStorageAvailable(false);
      if (requirePersist) return false;
    }
    show(next);
    return true;
  }

  const active = history.threads.find(thread => thread.id === history.activeId);
  const normalize = (value:string) => value.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
  const historyWords = normalize(historySearch).split(/\s+/).filter(Boolean);
  const visibleThreads = history.threads.filter(thread => historyWords.every(word=>normalize(thread.title+' '+thread.turns.at(-1)?.question).includes(word)));
  const draftKey = active?.id ?? 'new';
  const draft = drafts[draftKey] ?? '';
  const length = textLength(draft.trim());
  const tooLong = length > GUEST_MAX_LENGTH;
  const showCounter = length >= GUEST_MAX_LENGTH - 100;
  const counterId = useId();
  const disclosureId = useId();
  const discloseExternalAI = api.mode !== 'mock' && !active;
  const unanswered = active?.turns.at(-1)?.answer === null ? active.turns.at(-1) : undefined;
  const pendingHere = request?.threadId === active?.id && Boolean(request);

  function setDraft(key: string, value: string) {
    setDrafts(previous => ({ ...previous, [key]: value }));
  }
  function insertDraft(key: string, value: string) {
    setDrafts(previous => {
      const current = previous[key] ?? '';
      return { ...previous, [key]: current.trim() ? current + '\n' + value : value };
    });
  }

  useLayoutEffect(() => {
    const input = formRef.current?.querySelector('textarea');
    if (!input || historyOpen) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [draft, historyOpen]);

  function closeHistory() {
    setHistoryOpen(false);
    requestAnimationFrame(() => historyToggleRef.current?.focus({ preventScroll: true }));
  }

  useEffect(() => {
    if (!historyOpen || deleting) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !(event.target instanceof Node) ||
          !historyTitleRef.current?.closest('aside')?.contains(event.target)) return;
      event.preventDefault();
      closeHistory();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [historyOpen, deleting]);

  function showThread(id: string | null) {
    setHistoryOpen(false);
    update(previous => ({ ...previous, activeId: id }));
    requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
  }

  function revealLatest() {
    requestAnimationFrame(() => {
      const log = logRef.current;
      if (log && log.clientHeight) log.scrollTop = log.scrollHeight;
    });
  }

  useEffect(() => { revealLatest(); }, [active?.id]);

  async function getAnswer(threadId: string, turn: GuestTurn, prior: GuestTurn[]) {
    if (!loaded || inFlight.current || cooldown) return;
    const operation = { threadId, turnId: turn.id };
    inFlight.current = operation;
    setRequest(operation);
    setFailure(null);
    revealLatest();
    try {
      const answer = normalGuestAnswer(await api.sendGuestAssistantMessage({ text: turn.question, history: guestContext(prior, api.mode === 'mock') }));
      if (!answer) throw new Error('Empty response');
      const log = logRef.current;
      const isNearBottom = !log || log.scrollHeight - log.clientHeight - log.scrollTop < 90;
      update(previous => ({
        ...previous,
        threads: previous.threads.map(thread => thread.id !== threadId ? thread : {
          ...thread, updatedAt: Date.now(),
          turns: thread.turns.map(item => item.id === turn.id ? { ...item, answer } : item),
        }),
      }));
      if (historyRef.current.activeId === threadId && isNearBottom) revealLatest();
    } catch (error) {
      const limited = error instanceof ApiError && error.status === 429;
      if (limited) setCooldown(startCooldown(error.retryAt));
      setFailure({
        ...operation,
        message: limited
          ? 'Вопрос сохранён. Можно попробовать снова.'
          : 'Не удалось получить ответ. Вопрос сохранён в этом чате.',
      });
    } finally {
      if (inFlight.current === operation) { inFlight.current = null; setRequest(null); }
    }
  }

  function send(text: string) {
    const question = text.trim();
    if (!loaded || !question || textLength(question) > GUEST_MAX_LENGTH || inFlight.current || unanswered || cooldown) return;
    if (document.activeElement?.classList.contains('tg-send')) formRef.current?.querySelector('textarea')?.focus({ preventScroll: true });
    const turn: GuestTurn = { id: newId(), question, answer: null };
    const id = active?.id ?? newId();
    const prior = active?.turns ?? [];
    update(previous => ({
      activeId: id,
      threads: [{ id, title: active?.title ?? guestTitle(question), turns: [...(previous.threads.find(t => t.id === id)?.turns ?? []), turn], updatedAt: Date.now() }, ...previous.threads.filter(t => t.id !== id)],
    }));
    setDraft(draftKey, '');
    if(draftKey!==id) setRecoveredDrafts(previous=>{const next={...previous,[id]:previous[draftKey]??[]};delete next[draftKey];return next;});
    void getAnswer(id, turn, prior);
  }

  function editQuestion() {
    if (!active || !unanswered || inFlight.current) return;
    const previousTurns = active.turns.slice(0, -1);
    update(previous => ({
      activeId: previousTurns.length ? active.id : null,
      threads: previous.threads.flatMap(t => t.id !== active.id ? [t] : previousTurns.length ? [{ ...t, turns: previousTurns }] : []),
    }));
    const target = previousTurns.length ? active.id : 'new';
    setRecoveredDrafts(previous=>{
      const keep = [drafts[active.id], ...previous[active.id]??[], ...(target==='new'?[drafts.new,...previous.new??[]]:[])].filter(value=>value?.trim());
      const next = {...previous,[target]:[...new Set(keep)].filter(value=>value!==unanswered.question)};
      if(target!==active.id)delete next[active.id];
      return next;
    });
    setDraft(target, unanswered.question);
    setFailure(null);
    requestAnimationFrame(() => formRef.current?.querySelector('textarea')?.focus());
  }

  function deleteThread() {
    if (!deleting) return;
    const id = deleting.id;
    const removed = update(previous => ({
      activeId: previous.activeId === id ? null : previous.activeId,
      threads: previous.threads.filter(thread => thread.id !== id),
    }), cachedIds.current.has(id));
    if (!removed) {
      setDeleteError('Не удалось удалить сохранённый чат. Проверьте доступ сайта к хранилищу браузера.');
      return;
    }
    setDrafts(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setRecoveredDrafts(previous=>{const next={...previous};delete next[id];return next;});
    setDeleting(null);
    requestAnimationFrame(() => (historyOpen ? historyTitleRef.current : newRef.current ?? titleRef.current)?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send(draft);
  }

  const failureText = failure && failure.threadId === active?.id && failure.turnId === unanswered?.id
    ? failure.message : 'Ответ не получен. Вопрос можно отправить снова.';
  const replyStatus = pendingHere ? 'Готовлю ответ…' : request ? 'В другом чате ещё готовится ответ.' : '';

  return (
    <section className="guest-assistant" aria-label="Гостевой чат">
      <aside className="p-guest-history" id={historyId} hidden={!historyOpen} aria-label="История гостевых чатов">
        <header className="p-guest-history-head">
          <IconButton icon="back" label="К чату" className="trk-back" onClick={closeHistory} />
          <h2 className="trk-cardtitle" ref={historyTitleRef} tabIndex={-1}>История чатов</h2>
          <IconButton icon="plus" label="Новый чат" onClick={() => showThread(null)} disabled={!loaded} />
        </header>
        {history.threads.length > 0 && <SearchField label="Поиск в истории" placeholder="Поиск в истории" value={historySearch} onChange={setHistorySearch} />}
        {history.threads.length === 0 && <p className="p-guest-small">Здесь появятся ваши чаты.</p>}
        {historyWords.length > 0 && !visibleThreads.length && <div className="p-guest-no-history"><p>Чаты не найдены.</p><Button variant="line" size="s" onClick={()=>setHistorySearch('')}>Сбросить поиск</Button></div>}
        <ul className="p-guest-history-list">
          {visibleThreads.map(thread => (
            <li key={thread.id}>
              <button type="button" className="p-guest-history-link" aria-label={thread.title} aria-describedby={historyId + thread.id} aria-current={active?.id === thread.id ? 'true' : undefined} onClick={() => showThread(thread.id)}>
                <span>{thread.title}<small id={historyId + thread.id} title={chatFullTime(thread.updatedAt)}>{chatDate(thread.updatedAt)}</small></span>
              </button>
              <button type="button" className="trk-iconbtn trk-round p-guest-remove" aria-label={`Удалить чат: ${thread.title}`} onClick={() => { setDeleteError(null); setDeleting(thread); }}>
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
        <Button variant="line" size="s" className="p-guest-privacy-action" onClick={() => setPrivacyOpen(true)}>Конфиденциальность</Button>
        {!localAvailable && <output className="p-guest-small">Браузер не сохраняет историю.</output>}
      </aside>

      <div className={`p-guest-chat${active ? ' has-thread' : ' is-welcome'}`} hidden={historyOpen}>
        <header className="p-guest-chat-head">
          <div className="p-guest-chat-heading">
            {active ? (
              <h2 className="trk-cardtitle" ref={titleRef} tabIndex={-1}>{active.title}</h2>
            ) : (
              <div className="p-guest-brand-pill">
                <span className="p-guest-sparkle" aria-hidden="true"><Icon name="assistant" size={18} /></span>
                <span>ИИ-помощник TopRepet</span>
              </div>
            )}
          </div>
          <div className="p-guest-toolbar" aria-label="Управление чатами">
            <Button buttonRef={historyToggleRef} variant="line" size="s" className="p-guest-history-toggle" aria-expanded={historyOpen} aria-controls={historyId} onClick={() => { setHistoryOpen(true); requestAnimationFrame(() => historyTitleRef.current?.focus({ preventScroll: true })); }}>
              <Icon name="clock" size={16} />
              <span>История{history.threads.length > 0 ? ` (${history.threads.length})` : ''}</span>
            </Button>
            {active && <Button buttonRef={newRef} variant="line" size="s" onClick={() => showThread(null)} disabled={!loaded}>
              <Icon name="plus" size={16} />
              <span>Новый чат</span>
            </Button>}
          </div>
        </header>

        {!active && (
          <div className="p-guest-welcome">
            <span className="p-guest-welcome-orb" aria-hidden="true"><Icon name="assistant" size={28} /></span>
            <h2 className="p-guest-welcome-title" ref={titleRef} tabIndex={-1}>Чем помочь с учёбой?</h2>
            <p className="p-guest-welcome-lead">Объясню сложную тему простыми словами, разберу задачу по шагам или помогу подобрать репетитора</p>
          </div>
        )}

        {/* Scrollable transcript needs a keyboard entry point in browsers that do not focus scroll containers. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <div className="guest-conversation" id={logId} ref={logRef} role="log" aria-label="Диалог с помощником" aria-live="polite" tabIndex={active ? 0 : undefined} data-empty={!active}>
          {active?.turns.map(turn => (
            <div className="p-guest-turn" key={turn.id}>
              <div className="guest-message user">
                <span className="trk-sr">Вы: </span><p>{turn.question}</p>
              </div>
              {turn.answer && <div className="guest-message assistant">
                <BrandMark size={26} className="p-guest-avatar" />
                <span className="trk-sr">ИИ-помощник: </span><p>{turn.answer.text}</p>
              </div>}
            </div>
          ))}
        </div>
        <output className="p-guest-status" aria-live="polite" data-empty={!replyStatus}>{replyStatus}</output>
        {unanswered && !pendingHere && (
          <div className="p-guest-failure">
            <Note tone="bad">{cooldown ? cooldownMessage(cooldown) + ' Вопрос сохранён.' : failureText}</Note>
            <div className="p-guest-inline-actions">
              {!cooldown && <Button variant="line" size="s" disabled={!loaded || Boolean(request)} onClick={() => active && getAnswer(active.id, unanswered, active.turns.slice(0, -1))}>Повторить</Button>}
              <Button variant="line" size="s" disabled={Boolean(request)} onClick={editQuestion}>Изменить вопрос</Button>
            </div>
          </div>
        )}
        {cooldown && !unanswered && <Note tone="bad">{cooldownMessage(cooldown)}</Note>}
        {api.mode !== 'mock' && active?.turns.at(-1)?.answer && !draft && !request && !cooldown &&
          <StudyActions draft={value => {
            setDraft(draftKey, value);
            formRef.current?.querySelector('textarea')?.focus();
          }} />}
        {active && active.turns.filter(t=>t.answer).length>=2 && <HumanStudyHelp key={active.id} status={active.humanHelp??'idle'}
          catalog={[...active.turns].reverse().find(t=>t.answer?.subjectCatalogUrl)?.answer?.subjectCatalogUrl}
          change={action=>{const id=active.id;update(h=>({...h,threads:h.threads.map(t=>t.id===id?{...t,humanHelp:action==='decline'?'declined':'offered'}:t)}));}}/>}
        {(recoveredDrafts[draftKey]?.length??0)>0 && <div className="p-guest-draft-switch"><Button variant="line" size="s" disabled={Boolean(request)} onClick={()=>{const [next,...rest] = recoveredDrafts[draftKey];setDraft(draftKey,next);setRecoveredDrafts(previous=>({...previous,[draftKey]:draft.trim()?[...rest,draft]:rest}));formRef.current?.querySelector('textarea')?.focus();}}>Другой черновик</Button></div>}
        {discloseExternalAI && <p id={disclosureId} className="p-guest-small">Вопрос и последние сообщения передаются ИИ. Не вводите личные данные.</p>}
        <form className="guest-compose" ref={formRef} onSubmit={submit} aria-controls={logId}>
          <div className={`tg-compose-row tr-chat-entry tr-chat-entry--text${draft.trim() ? ' has-draft' : ''}`}>
            <textarea className="tg-input" aria-label="Сообщение помощнику" value={draft}
              onChange={event => setDraft(draftKey, event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                  event.preventDefault();
                  send(draft);
                }
              }}
              placeholder="Ваш вопрос" rows={1} onPointerDown={(e) => { e.currentTarget.dataset.pointerEntry = "true"; }} onBlur={(e) => { delete e.currentTarget.dataset.pointerEntry; }} aria-invalid={tooLong || undefined} aria-describedby={[discloseExternalAI && disclosureId, showCounter && counterId].filter(Boolean).join(' ') || undefined} />
            <IconButton type="submit" className="tg-send" icon="send-up" label="Отправить сообщение"
              disabled={!loaded || !length || tooLong || Boolean(request) || Boolean(unanswered) || Boolean(cooldown)} />
          </div>
          {showCounter && <div id={counterId} className="cap">{tooLong && <strong role="alert">Сократите вопрос. </strong>}{length} / {GUEST_MAX_LENGTH}</div>}
        </form>
        {!active && (
          <div className="p-guest-examples" aria-label="Примеры вопросов">
            {EXAMPLES.map((item) => (
              <button key={item.label} type="button" className="p-guest-prompt-card" disabled={!loaded || Boolean(request) || Boolean(cooldown)}
                onClick={() => { insertDraft(draftKey, item.text); formRef.current?.querySelector('textarea')?.focus(); }}>
                <span className="p-guest-prompt-ic" aria-hidden="true"><Icon name={item.icon} size={18} /></span>
                <span className="p-guest-prompt-body">
                  <b>{item.label}</b>
                  <small>{item.text}</small>
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="p-guest-footer-bar">
          <Button to={loginHref} variant="line" size="s" className="p-guest-photo-btn" aria-label="Войти, чтобы прикрепить фото">
            <Icon name="image-plus" size={16} />
            <span>Прикрепить фото после входа</span>
          </Button>
        </div>
        <DifficultTopics guest draft={value=>{insertDraft(draftKey,value);formRef.current?.querySelector('textarea')?.focus();}}/>
      </div>
      <Modal open={privacyOpen} onClose={() => setPrivacyOpen(false)} title="Конфиденциальность чата">
        <p>{localAvailable ? 'Гостевая история хранится в этом браузере и не переносится в аккаунт.' : 'История доступна только до закрытия страницы.'}</p>
        <p>История хранит до 20 последних чатов и до 24 последних вопросов с ответами в каждом. Черновики живут только в открытой вкладке.</p>
        <p>{api.mode === 'mock' ? 'Сообщения не отправляются внешнему сервису.' : 'Вопрос и последние сообщения передаются ИИ.'} Не указывайте личные данные.</p>
      </Modal>
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={deleteThread}
        title="Удалить чат?" error={deleteError} text="Переписка будет удалена из истории этого браузера." variant="danger" confirmLabel="Удалить чат" />
    </section>
  );
}
