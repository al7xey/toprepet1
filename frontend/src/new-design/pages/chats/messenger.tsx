import '../../ux-request-chat.css';
import {Appointment} from './appointment';
import { ChatReview } from './review';
import { documentScale } from '@/shared/ui/document-scale';
import { usePolling } from '../../lib/usePolling';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, NavLink, useLocation, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import type { Conversation, Message, Role } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ChatReportDialog } from './report';
import { useChatDraft } from './drafts';
import { CHAT_MESSAGE_LIMIT, textLength } from '../../lib/request-limits';
import { plural } from '../../lib/format';
import { chatClock,chatDayKey,chatDayTitle,chatFullTime,chatRowTime } from '../../lib/chat-date';
import { Avatar, BackLink, Button, ConfirmDialog, EmptyState, FormError, Icon, IconButton, Modal, Note, PageHeader, Rows, Skeleton, SearchField, UnreadBadge, useToast } from '../../ui';

import './messenger-glass.css';
import './chat-entry.css';

type Side = Extract<Role, 'student' | 'tutor'>;

const LIST_POLL_MS = 10_000;
const THREAD_POLL_MS = 5_000;

function presenceLabel(c: Conversation) {
  return c.peerOnline === true ? 'онлайн' : c.peerOnline === false ? 'не в сети' : null;
}
/** Ответ хранится в тексте первой строкой: «↩ Имя: цитата». */
const REPLY = '↩ ';
function splitReply(value: string) {
  const text = value.replace(/^↩\uFE0F? /, REPLY);
  if (!text.startsWith(REPLY)) return { quote: null, body: value };
  const cut = text.indexOf('\n');
  return { quote: text.slice(REPLY.length, cut < 0 ? undefined : cut), body: cut < 0 ? '' : text.slice(cut + 1) };
}

/** Цитата в ответе: имя автора сверху, текст ниже, без цветной полоски. */
function QuoteBlock({ text }: { text: string }) {
  const at = text.indexOf(': ');
  const author = at > 0 ? text.slice(0, at) : '';
  const quoted = at > 0 ? text.slice(at + 2) : text;
  return <span className="tg-quote">{author && <b className="tg-quote-author">{author}</b>}<span className="tg-quote-text">{quoted}</span></span>;
}

function MessagePreview({ text }: { text: string }) {
  const { quote, body } = splitReply(text);
  return <>{body || (quote ? 'Ответ на сообщение' : 'Диалог пока пуст')}</>;
}
function InboxPreview({ id, text }: { id: string; text: string }) {
  const draft = useChatDraft(id);
  if (!draft.pending && (draft.text.trim() || draft.photo || draft.reply || draft.others.length)) {
    const preview = draft.text.trim() || (draft.photo ? 'Фото' : draft.reply ? 'Ответ' : 'Другой черновик');
    return <><b className="tg-draft-label">Черновик:</b> {preview}</>;
  }
  return <MessagePreview text={text} />;
}
/** Сообщения как в мессенджере: слева список диалогов, справа переписка. На телефоне — два экрана с кнопкой «назад». */
export function Messenger({ role }: { role: Side }) {
  const { id } = useParams();
  const base = role === 'tutor' ? '/tutor/chats' : '/me/chats';
  const chats = useQuery('chats', () => api.listConversations());
  const reloadChats = chats.reload;
  usePolling(reloadChats, LIST_POLL_MS);
  const all = chats.data ?? [];
  const { user } = useSession();
  const location = useLocation();
  const saved = location.state?.chatList;
  const [query, setQuery] = useState<string>(() => user && saved?.owner === user.id && typeof saved.query === 'string' ? saved.query : '');
  // Older navigation entries may contain unreadOnly. Never let a retired
  // filter silently hide conversations; preserve only the typed search.
  const listState = query && user ? { chatList: { owner: user.id, query } } : undefined;
  const searchTools = useRef<HTMLDivElement>(null);
  const changeQuery = (value: string) => {
    setQuery(value);
    if (!value) searchTools.current?.querySelector('input')?.focus();
  };
  const normalize = (value:string) => value.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
  const q = normalize(query);
  useLayoutEffect(() => {
    if (!id) return;
    const root = document.documentElement;
    root.classList.add('trk-conversation-open');
    return () => { root.classList.remove('trk-conversation-open'); };
  }, [id]);
  const list = all.filter(c => !q || q.split(/\s+/).every(word => normalize(c.peerName + ' ' + (c.lastMessage ?? '')).includes(word)));
  return (
    <AppLayout role={role} chat={id ? 'thread' : 'list'} conversationList={chats}>
      <div className={`tg tg-inbox${id ? ' open' : ''}${id ? ' tg-pair' : ''}`}>
        <aside className="tg-list" aria-label="Диалоги">
          <div className="tg-list-head">
            <PageHeader title="Сообщения" />
            <div className="tg-tools" ref={searchTools}>
              <SearchField value={query} onChange={changeQuery} label="Поиск диалогов по имени или последнему сообщению" placeholder="Поиск диалогов" />
            </div>
          </div>
          {q && !chats.loading && !chats.error && list.length>0 && <output aria-live="polite" className="tg-filter-count">Найдено: {list.length}</output>}
          {chats.error && <div className="tg-pad tg-list-error"><Note tone="bad" action={<Button size="s" variant="line" onClick={reloadChats}>Повторить</Button>}>{chats.error}</Note></div>}
          {chats.loading && !chats.data && <div className="tg-list-loading" aria-busy="true">
            <output className="trk-sr">Загружаем диалоги</output>
            {[0, 1, 2].map((row) => <div key={row} aria-hidden="true"><Skeleton width={44} height={44} radius={22} /><Skeleton width="100%" height={26} radius={13} /></div>)}
          </div>}
          {chats.data && q && list.length === 0 && <div className="tg-search-empty">
            <span className="tg-state-icon" aria-hidden="true"><Icon name="search" /></span>
            <output>Диалоги не найдены.</output>
            {q && <span className="muted sm">Ищем по имени собеседника и последнему сообщению.</span>}
            <Button size="s" variant="line" onClick={() => changeQuery('')}>Показать все диалоги</Button>
          </div>}
          {chats.data && !q && all.length === 0 && (
            <div className="tg-pad">
              <EmptyState icon="chat" title="Сообщений пока нет"
                text={role === 'student' ? 'Напишите репетитору из его анкеты.' : 'Ученик пишет первым: когда это случится, диалог появится здесь.'}
                actions={role === 'student' ? <Button to="/teachers">Найти репетитора</Button> : undefined} />
            </div>
          )}
          <nav className="tg-rows" aria-label="Список переписок">
            {list.map((c) => (
              <NavLink key={c.id} className={`tg-row${c.id === id ? ' on' : ''}`} to={`${base}/${c.id}`} state={listState}>
                <span className="tg-row-avatar" aria-hidden="true">
                  <Avatar name={c.peerName} photo={c.peerPhoto} size={52} />
                </span>
                <span className="tg-row-link tg-person-row">
                  <b className="tg-person-name" title={c.peerName}>{c.peerName}</b>
                  <span className="tg-row-text">
                    <span className="tg-last-message"><InboxPreview id={c.id} text={c.lastMessage || ''} /></span>
                  </span>
                  <span className="tg-row-meta">
                    {c.updatedAt && <time className="tg-row-time" dateTime={c.updatedAt} title={chatFullTime(c.updatedAt,user?.timezone)}>{chatRowTime(c.updatedAt,user?.timezone)}</time>}
                    <UnreadBadge count={c.unread} className="tg-unread" announce />
                  </span>
                </span>
              </NavLink>
            ))}
          </nav>
        </aside>
        <section className="tg-main">
          {id ? <Dialog key={id} id={id} role={role} base={base} listState={listState} initial={all.find((c) => c.id === id)} onRead={reloadChats} /> : (
            <div className="tg-placeholder tg-idle"><span className="tg-state-icon" aria-hidden="true"><Icon name="chat" /></span><b>Выберите диалог слева</b><span>Здесь появится переписка.</span></div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}

function Dialog({ id, role, base, listState, initial, onRead }: { id: string; role: Side; base: string; listState?: { chatList: { owner: string; query: string } }; initial?: Conversation; onRead: () => void }) {
  const origin: unknown = useLocation().state?.from;
  const backLabel = typeof origin === 'string' && /^\/(?:me|tutor)\/lessons\/[^/]+\/?$/.test(origin) ? 'К уроку'
    : role === 'student' && typeof origin === 'string' && /^\/me\/requests\/[^/?#]+\/?$/.test(origin) ? 'К заявке'
    : origin === '/me/tutors' ? 'К моим репетиторам' : origin === '/tutor/students' ? 'К ученикам' : 'Назад к списку';
  const conversation = useQuery<Conversation | { unavailable: string }>(`chat-${id}`, async () => {
    try { return await api.getConversation(id); }
    catch (err) {
      // A stale row in the inbox is not grounds to keep showing a closed room.
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) return { unavailable: err.message };
      throw err;
    }
  }, initial);
  const unavailable = conversation.data && 'unavailable' in conversation.data ? conversation.data : null;
  const stateError = unavailable?.unavailable ?? conversation.error;
  const c = conversation.data && 'id' in conversation.data ? conversation.data : undefined;
  const [reportOpen, setReportOpen] = useState(false);
  const tutorId = role === 'student' ? c?.tutorId : undefined;
  const profile = tutorId && c?.profileVisible !== false ? `/teachers/${tutorId}/` : undefined;
  const profileState = { back: `${base}/${id}` };
  const messages = useQuery(`messages-${id}`, () => api.listMessages(id));
  const [older, setOlder] = useState<Message[]>([]);
  const [hasOlder, setHasOlder] = useState(true);
  const previous = useRef<Message[]>([]);
  const reload = messages.reload;
  usePolling(reload, THREAD_POLL_MS);
  usePolling(conversation.reload, THREAD_POLL_MS);
  const mark = useMutation(async (throughMessageId: string) => {
    await api.markConversationRead(id, throughMessageId);
    onRead();
    return true;
  });
  useEffect(() => {
    const current = messages.data;
    if (!current?.length) return;
    if (current.length === 100 && previous.current.length < 100) setHasOlder(true);
    const ids = new Set(current.map((m) => m.id));
    if (current.length < 100 || (previous.current.length && !previous.current.some((m) => ids.has(m.id)))) {
      setOlder([]);
      setHasOlder(current.length === 100);
    } else {
      const first = current[0];
      const archived = previous.current.filter((m) => m.at < first.at || (m.at === first.at && m.id < first.id));
      if (archived.length) setOlder((prev) => [...new Map([...prev, ...archived].map((m) => [m.id, m])).values()]);
    }
    previous.current = current;
  }, [messages.data]);
  const history = useMutation(async () => {
    const first = older[0] ?? messages.data?.[0];
    if (!first) return;
    const page = await api.listMessages(id, { before: first.id });
    setOlder((prev) => [...page, ...prev]);
    setHasOlder(page.length === 100);
  });
  const list = [...new Map([...older, ...(messages.data ?? [])].map((m) => [m.id, m])).values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  if (!c) return (
    <>
      <header className="tg-head"><BackLink to={base} state={listState} className="tg-back">{backLabel}</BackLink><b>Сообщения</b></header>
      <div className="tg-placeholder tg-idle" role={stateError ? 'alert' : undefined} aria-busy={!stateError}>
        <span className="tg-state-icon" aria-hidden="true"><Icon name={stateError ? 'alert' : 'chat'} /></span>
        <b>{stateError ? 'Диалог недоступен' : 'Открываем диалог…'}</b>
        {stateError && <span>{stateError}</span>}
        {stateError && (unavailable
          ? <Button to={base} state={listState} variant="fill">К диалогам</Button>
          : <Button variant="line" onClick={conversation.reload}>Повторить</Button>)}
      </div>
    </>
  );
  const presence = presenceLabel(c);
  const peerDetails = <span className="tg-head-text">
    <b>{c.peerName}</b>
    {presence && <small>{presence}</small>}
  </span>;
  return (
    <>
      <header className="tg-head tg-head-reports">
        <BackLink to={base} state={listState} className="tg-back">{backLabel}</BackLink>
        {profile ? (
          <Link className="tg-peer tg-peer-avatar tg-identity" to={profile} state={profileState} aria-label={`Анкета: ${c.peerName}`}>
            <Avatar name={c.peerName} photo={c.peerPhoto} size={36} />
            {peerDetails}
          </Link>
        ) : (
          <span className="tg-peer tg-identity"><Avatar name={c.peerName} photo={c.peerPhoto} size={36} />
            {peerDetails}
          </span>
        )}
        <IconButton icon="flag" label="Пожаловаться на диалог" className="tg-flag" onClick={() => setReportOpen(true)} />
      </header>
      <div className="tg-context-actions">
      {!c.blocked&&api.chatAppointment&&<Appointment key={c.id} id={c.id} role={role} latest={list.at(-1)?.id}/>}
      {role === 'student' && api.chatReview && <ChatReview id={c.id} />}
      </div>
      {reportOpen && <ChatReportDialog id={c.id} alreadyBlocked={!!c.blocked} onClose={() => setReportOpen(false)}
        onBlock={() => { conversation.setData({ ...c, blocked: true }); onRead(); }} />}
      {(messages.error || history.error || mark.error) && <div className="tg-pad tg-feedback">
        <FormError error={messages.error ?? history.error ?? mark.error} />
        {messages.error && <Button size="s" variant="line" onClick={messages.reload}>Повторить загрузку сообщений</Button>}
      </div>}
      <Thread key={c.id} conversation={c} list={list} markRead={mark.run} older={hasOlder && Boolean(older.length || messages.data?.length === 100)} loadingOlder={history.pending} loadOlder={history.run} loading={messages.loading && !messages.data} failed={!messages.data && Boolean(messages.error)} onSent={(m) => { messages.setData((prev) => [...(prev ?? []), m]); onRead(); }} onRemoved={(removed) => { setOlder((prev) => prev.filter((m) => m.id !== removed)); messages.setData((prev) => (prev ?? []).filter((m) => m.id !== removed)); }} />
    </>
  );
}

function Thread({ conversation, list, loading, failed, onSent, onRemoved, older, loadingOlder, loadOlder, markRead }: { conversation: Conversation; list: Message[]; loading: boolean; failed: boolean; older: boolean; loadingOlder: boolean; loadOlder: () => Promise<unknown>; markRead: (id: string) => Promise<boolean | undefined>; onSent: (m: Message) => void; onRemoved: (id: string) => void }) {
  const { user } = useSession();
  const { text, setText, reply, setReply, pending, error, send, others, switchDraft, photo: attachedFile, setPhoto } = useChatDraft(conversation.id);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const toast = useToast();
  const remove = useMutation(async (m: Message) => { await api.deleteMessage(conversation.id, m.id); return true; });
  const [menu, setMenu] = useState<{ m: Message; x: number; y: number; mobile: boolean } | null>(null);
  const [removing, setRemoving] = useState<Message | null>(null);
  const [vanishing, setVanishing] = useState<string[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuOrigin = useRef<HTMLButtonElement | null>(null);
  const restoreMenuFocus = () => {
    const origin = menuOrigin.current;
    requestAnimationFrame(() => {
      if (origin?.isConnected && !origin.closest('[inert]') && document.activeElement === document.body)
        origin.focus({ preventScroll: true });
    });
  };
  // долгое нажатие или правая кнопка мыши открывает меню сообщения, как в Telegram
  const hold = useRef<{ timer: number; x: number; y: number; ready: boolean } | null>(null);
  const recentTouch = useRef(0);
  const releaseClickGuard = useRef<(() => void) | null>(null);
  const guardReleaseClick = () => {
    releaseClickGuard.current?.();
    const clear = () => {
      document.removeEventListener('click', swallow, true);
      document.removeEventListener('pointerdown', clear, true);
      window.clearTimeout(timer);
      releaseClickGuard.current = null;
    };
    const swallow = (event: MouseEvent) => { event.preventDefault(); event.stopImmediatePropagation(); clear(); };
    const timer = window.setTimeout(clear, 700);
    document.addEventListener('click', swallow, true);
    document.addEventListener('pointerdown', clear, true);
    releaseClickGuard.current = clear;
  };
  const [pressedMessage, setPressedMessage] = useState<string | null>(null);
  const stopHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
    setPressedMessage(null);
  };
  useEffect(() => () => { stopHold(); releaseClickGuard.current?.(); }, []);
  const openMenu = (m: Message, x: number, y: number, origin: HTMLButtonElement | null = null) => {
    menuOrigin.current = origin;
    setMenu({ m, mobile: window.matchMedia('(max-width: 760px), (pointer: coarse)').matches, x, y });
  };
  const holdProps = (m: Message) => ({
    onPointerDown: (event: { clientX: number; clientY: number; pointerType: string; isPrimary: boolean }) => {
      if (!event.isPrimary || event.pointerType === 'mouse' || menu) return;
      recentTouch.current = Date.now();
      stopHold();
      const { clientX: x, clientY: y } = event;
      hold.current = { x, y, ready: false, timer: window.setTimeout(() => { if (hold.current) { hold.current.ready = true; setPressedMessage(m.id); } }, 350) };
    },
    onPointerUp: () => {
      const touch = hold.current;
      if (touch?.ready) { guardReleaseClick(); openMenu(m, touch.x, touch.y); }
      stopHold();
    },
    onPointerLeave: stopHold,
    onPointerCancel: stopHold,
    onPointerMove: (event: { clientX: number; clientY: number }) => {
      const touch = hold.current;
      if (touch && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 10) stopHold();
    },
    onContextMenu: (e: { preventDefault: () => void; clientX: number; clientY: number }) => { e.preventDefault(); if (Date.now() - recentTouch.current < 1000) return; stopHold(); openMenu(m, e.clientX, e.clientY); },
  });
  useLayoutEffect(() => {
    const popup = menuRef.current;
    if (!menu || menu.mobile || !popup) return;
    const viewport = window.visualViewport;
    const place = () => {
      const edge = 8;
      const scale = documentScale();
      const x = (viewport?.offsetLeft ?? 0) / scale;
      const y = (viewport?.offsetTop ?? 0) / scale;
      const width = (viewport?.width ?? window.innerWidth) / scale;
      const height = (viewport?.height ?? window.innerHeight) / scale;
      popup.style.maxInlineSize = `${Math.max(1, width - 2 * edge)}px`;
      popup.style.maxBlockSize = `${Math.max(1, height - 2 * edge)}px`;
      popup.style.left = `${Math.max(x + edge, Math.min(menu.x / scale, x + width - popup.offsetWidth - edge))}px`;
      popup.style.top = `${Math.max(y + edge, Math.min(menu.y / scale, y + height - popup.offsetHeight - edge))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(popup);
    window.addEventListener('resize', place);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [menu]);
  useEffect(() => {
    if (!menu || menu.mobile) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    const close = (e: Event) => {
      if (e instanceof window.KeyboardEvent) {
        if (e.key === 'Escape') { e.preventDefault(); setMenu(null); restoreMenuFocus(); }
      } else if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [menu]);
  const moveMenuFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')];
    if (!items.length) return;
    event.preventDefault();
    const index = items.findIndex((item) => item === document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (index + 1) % items.length
      : index <= 0 ? items.length - 1 : index - 1;
    items[next]?.focus({ preventScroll: true });
  };
  const authorName = (m: Message) => (m.authorId === user?.id ? 'Вы' : conversation.peerName);
  const doReply = (m: Message) => { setReply({ author: authorName(m), text: splitReply(m.text ?? '').body || m.card?.title || (m.imageUrl ? 'Фото' : 'Сообщение') }); setMenu(null); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); };
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (manualCopy !== null) {
      copyField.current?.focus({ preventScroll: true });
      copyField.current?.select();
    }
  }, [manualCopy]);
  const doCopy = async (m: Message) => {
    const body = m.card ? [m.card.title,...m.card.rows.map(([key,value])=>key+': '+value)].join('\n') : splitReply(m.text ?? '').body;
    setMenu(null);
    try {
      await navigator.clipboard.writeText(body);
      toast('Текст скопирован');
    } catch {
      setManualCopy(body);
    }
  };
  const doRemove = async (m: Message) => {
    setMenu(null);
    setVanishing((v) => [...v, m.id]);
    const [ok] = await Promise.all([remove.run(m), new Promise((r) => window.setTimeout(r, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 560))]);
    setVanishing((v) => v.filter((x) => x !== m.id));
    if (ok) onRemoved(m.id);
    else toast('Не удалось удалить сообщение', 'bad');
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const validationId = useId();
  const [viewPhotoId, setViewPhotoId] = useState<string | null>(null);
  const [unavailablePhoto, setUnavailablePhoto] = useState<string | null>(null);
  const [photoAttempt, setPhotoAttempt] = useState(0);
  const viewedPhoto = viewPhotoId ? list.find(message => message.id === viewPhotoId && message.imageUrl) : undefined;
  const [photoError, setPhotoError] = useState('');
  const [validatingPhoto,setValidatingPhoto]=useState(false);
  const photoSelection = useRef(0);
  useEffect(() => () => { photoSelection.current++; }, []);
  // The URL belongs to this mounted preview, not to the stored File draft.
  const previewRef = useCallback((img: HTMLImageElement | null) => {
    if (!img || !attachedFile) return;
    const url = URL.createObjectURL(attachedFile);
    img.src = url;
    return () => { URL.revokeObjectURL(url); };
  }, [attachedFile]);
  const preservingScroll = useRef(false);
  const followLatest = useRef(true);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const latestMessage = list.at(-1)?.id;
  const readThrough = useRef('');
  const readInFlight = useRef(false);
  const incomingKey = list.filter((m) => m.authorId && m.authorId !== user?.id).map((m) => m.id).join(',');
  useEffect(() => {
    const root = scroller.current;
    if (!root || !incomingKey) return;
    let active = true;
    let raf = 0;
    const advance = async () => {
      if (!active || readInFlight.current || document.visibilityState !== 'visible' || !document.hasFocus()) return;
      const frame = root.getBoundingClientRect();
      let candidate: HTMLElement | undefined;
      for (const row of root.querySelectorAll<HTMLElement>('[data-incoming-id]')) {
        const rect = row.getBoundingClientRect();
        // Keep partial slivers at the viewport edge from marking a message as read.
        const visible = Math.min(rect.bottom, frame.bottom) - Math.max(rect.top, frame.top);
        if (visible >= Math.min(20, rect.height) && rect.height > 0) candidate = row;
      }
      const id = candidate?.dataset.incomingId;
      const cursor = candidate?.dataset.incomingCursor;
      if (!id || !cursor || cursor <= readThrough.current) return;
      readInFlight.current = true;
      const ok = await markRead(id);
      if (ok) readThrough.current = cursor;
      readInFlight.current = false;
      if (ok) root.dispatchEvent(new Event('toprepet-read-complete'));
    };
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { void advance(); });
    };
    const resize = new ResizeObserver(update);
    resize.observe(root);
    for (const row of root.querySelectorAll('[data-incoming-id]')) resize.observe(row);
    root.addEventListener('scroll', update, { passive: true });
    root.addEventListener('toprepet-read-complete', update);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      resize.disconnect();
      root.removeEventListener('scroll', update);
      root.removeEventListener('toprepet-read-complete', update);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [incomingKey, markRead]);
  const previousPage = async () => {
    const node = scroller.current;
    if (!node) return;
    const height = node.scrollHeight;
    preservingScroll.current = true;
    await loadOlder();
    const top = node.scrollTop;
    requestAnimationFrame(() => { if (node.isConnected) node.scrollTop = top + node.scrollHeight - height; preservingScroll.current = false; });
  };
  useLayoutEffect(() => {
    if (preservingScroll.current || !followLatest.current) return;
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [list.length, latestMessage]);

  // Keep the entire stack inside the keyboard's visible area, not just the input.
  useEffect(() => {
    const viewport = window.visualViewport;
    const main = scroller.current?.closest<HTMLElement>('.tg-main');
    if (!viewport || !main) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const bounds = main.getBoundingClientRect();
        const mobile = window.matchMedia('(max-width: 760px)').matches;
        const inset = mobile && viewport.scale === 1 ? Math.max(0, bounds.bottom - viewport.offsetTop - viewport.height) : 0;
        main.style.setProperty('--chat-keyboard-inset', `${inset}px`);
        main.style.setProperty('--chat-visible-height', `${Math.max(0, bounds.height - inset)}px`);
        main.classList.toggle('keyboard-open', inset > 80);
      });
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    update();
    return () => {
      cancelAnimationFrame(raf);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      main.style.removeProperty('--chat-keyboard-inset');
      main.style.removeProperty('--chat-visible-height');
      main.classList.remove('keyboard-open');
    };
  }, []);
  useLayoutEffect(() => {
    const log = scroller.current;
    if (!log) return;
    // The log shrinks when the composer, error banner, or keyboard takes space.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (followLatest.current) log.scrollTop = log.scrollHeight; });
    });
    observer.observe(log);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  const grow = () => {
    const node = input.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 140)}px`;
  };
  useLayoutEffect(grow, [text]);

  // Django считает и цитату, и текст, без пробелов по краям, по символам Unicode.
  const quote = reply ? `${REPLY}${reply.author}: ${Array.from(reply.text.replace(/\s+/g, ' ')).slice(0, 90).join('')}\n` : '';
  const value = quote + text.trim();
  const excess = textLength(value) - CHAT_MESSAGE_LIMIT;
  const tooLong = excess > 0;
  const submit = async () => {
    const file = attachedFile;
    if ((!text.trim() && !file) || pending || validatingPhoto || tooLong) return;
    // Upload receipts can be lost. Do not retain an attachment that might already have arrived.
    if (file) setPhoto(null);
    if (document.activeElement?.classList.contains('tg-send')) input.current?.focus({ preventScroll: true });
    setPhotoError('');
    const sent = await send((requestId) => file
      ? api.sendPhoto(conversation.id, file, value || undefined)
      : api.sendMessage(conversation.id, value, requestId), Boolean(file));
    if (sent) {
      followLatest.current = true;
      onSent(sent);
    }
  };
  const pickPhoto = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    const selection=++photoSelection.current;
    const supported = file.type ? ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) : /\.(?:jpe?g|png|webp)$/i.test(file.name);
    if (!supported || !file.size || file.size>10_000_000) {
      setValidatingPhoto(false);
      setPhotoError(!supported ? 'Выберите фото в формате JPG, PNG или WebP.' : !file.size ? 'Файл пуст. Выберите другое фото.' : 'Фото больше 10 МБ. Выберите файл меньшего размера.');
      return;
    }
    const selected=file.type ? file : new File([file],file.name,{type:/\.png$/i.test(file.name)?'image/png':/\.webp$/i.test(file.name)?'image/webp':'image/jpeg'});
    const url=URL.createObjectURL(selected);
    setValidatingPhoto(true);
    try {
      const img=new Image();img.src=url;await img.decode();
      if(selection!==photoSelection.current)return;
      if(img.naturalWidth*img.naturalHeight>20_000_000){setPhotoError('Фото больше 20 мегапикселей. Выберите фото меньшего разрешения.');return;}
      setPhotoError('');setPhoto(selected);
    } catch {if(selection===photoSelection.current)setPhotoError('Не удалось открыть выбранное фото. Выберите другое.');}
    finally {URL.revokeObjectURL(url);if(selection===photoSelection.current)setValidatingPhoto(false);}
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter отправляет, Shift+Enter — новая строка (как в Telegram)
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) { e.preventDefault(); void submit(); }
  };

  const canAct = (m: Message) => !conversation.blocked || Boolean(splitReply(m.text ?? '').body || m.card) || m.authorId === user?.id;
  const menuActions = menu && (
    <>
      {!conversation.blocked && <button type="button" role="menuitem" onClick={() => doReply(menu.m)}>Ответить</button>}
      {(splitReply(menu.m.text ?? '').body || menu.m.card) && <button type="button" role="menuitem" onClick={() => doCopy(menu.m)}>Копировать</button>}
      {menu.m.authorId === user?.id && <button type="button" role="menuitem" className="danger" onClick={() => { setRemoving(menu.m); setMenu(null); }}>Удалить</button>}
    </>
  );
  return (
    <>
      <div className="tg-thread-frame">
      <div className="tg-thread" ref={scroller} tabIndex={-1} role="log" aria-label={`Переписка: ${conversation.peerName}`} aria-relevant="additions" aria-atomic="false" onScroll={(event) => {
        const node = event.currentTarget;
        const remaining = node.scrollHeight - node.clientHeight - node.scrollTop;
        followLatest.current = remaining < 80;
        setAwayFromLatest(remaining > node.clientHeight);
      }}>
        {older && <Button variant="line" size="s" loading={loadingOlder} onClick={() => void previousPage()}>Предыдущие сообщения</Button>}
        {loading && <div className="tg-thread-loading" aria-busy="true">
          <output className="trk-sr">Загружаем сообщения</output>
          <Skeleton width="55%" height={44} radius={20} /><Skeleton width="38%" height={44} radius={20} /><Skeleton width="48%" height={44} radius={20} />
        </div>}
        {!loading && !failed && !conversation.blocked && list.length === 0 && <p className="tg-note">
          {user?.role === 'tutor' ? 'Здесь можно обсудить занятие с учеником.' : 'Задайте репетитору вопрос или обсудите занятие.'}
        </p>}
        {list.map((m, i) => {
          const prev = list[i - 1];
          const newDay = !prev || chatDayKey(prev.at,user?.timezone) !== chatDayKey(m.at,user?.timezone);
          const mine = m.authorId === user?.id;
          const joined = !newDay && m.kind !== 'event' && prev?.kind !== 'event' && prev?.authorId === m.authorId;
          return (
            <div key={m.id} className="tg-fragment">
              {newDay && <div className="tg-day"><span>{chatDayTitle(m.at,user?.timezone)}</span></div>}
              {m.kind === 'event'
                ? <div className="tg-sys">{m.text}</div>
                : (
                  <div data-incoming-id={mine || !m.authorId ? undefined : m.id}
                    data-incoming-cursor={mine || !m.authorId ? undefined : `${m.at}/${m.id}`}
                    className={`tg-msg ${mine ? 'out' : 'in'}${joined ? ' joined' : ''}${menu?.m.id === m.id || pressedMessage === m.id ? ' selected' : ''}${m.imageUrl ? ' has-photo' : ''}${m.text || m.card ? ' has-caption' : ''}${vanishing.includes(m.id) ? ' dust' : ''}`} {...(canAct(m) ? holdProps(m) : {})}>
                    {m.imageUrl && <button type="button" className="tg-open-photo" aria-label="Увеличить фото" onClick={() => {setUnavailablePhoto(null);setViewPhotoId(m.id);}}><img className="tg-photo" src={m.imageUrl} crossOrigin="use-credentials" alt="Фото в сообщении" loading="lazy" onLoad={() => { if (followLatest.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }} /></button>}
                    <div className="tg-message-body">
                      <span className="trk-sr">{authorName(m)}: </span>
                      {m.card ? (
                        <div className="tg-card">
                          <b>{m.card.title}</b>
                          <Rows boxed rows={m.card.rows.map(([k, v]) => (k === 'Сообщение' || v.includes('\n') ? [k, v, 'block'] as [string, string, 'block'] : [k, v] as [string, string]))} />
                        </div>
                      ) : m.text && (() => { const { quote, body } = splitReply(m.text); return <span className="tg-text">{quote && <QuoteBlock text={quote} />}{body}</span>; })()}
                      <small><time dateTime={m.at} title={chatFullTime(m.at,user?.timezone)}>{chatClock(m.at,user?.timezone)}</time>{mine && <span className="tg-receipt" title={m.read ? 'Прочитано' : 'Отправлено'}><Icon name={m.read ? 'ticks' : 'tick'} /><span className="trk-sr">{m.read ? 'Прочитано' : 'Отправлено'}</span></span>}</small>
                    </div>
                    {canAct(m) && <button type="button" className="tg-msg-more" aria-label="Действия с сообщением" aria-haspopup="true" aria-expanded={menu?.m.id === m.id} onKeyDown={(event) => {
                      if (event.key === 'Delete' && mine) {
                        event.preventDefault();
                        setRemoving(m);
                      }
                    }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(m, r.left, r.bottom + 4, e.currentTarget); }}><Icon name="more" /></button>}
                  </div>
                )}
            </div>
          );
        })}
      </div>
      {awayFromLatest && <div className="tg-latest">
        <Button size="s" variant="line" onClick={() => {
          const log = scroller.current;
          if (!log) return;
          followLatest.current = true;
          log.scrollTop = log.scrollHeight;
          setAwayFromLatest(false);
          log.focus({ preventScroll: true });
        }}><span aria-hidden="true" className="tg-latest-icon"><Icon name="down" /></span><span className="tg-latest-label">К последним сообщениям</span></Button>
      </div>}
      </div>
      {viewedPhoto?.imageUrl && <Modal open onClose={() => setViewPhotoId(null)} width={900} title="Фото в сообщении" className="tg-photo-viewer">
        {unavailablePhoto===viewedPhoto.id ? <div className="tg-photo-unavailable"><Icon name="alert" /><output>Не удалось загрузить фото.</output><Button variant="line" size="s" onClick={()=>{setUnavailablePhoto(null);setPhotoAttempt(n=>n+1);}}>Повторить</Button></div>
          : <img key={photoAttempt} src={viewedPhoto.imageUrl} alt="Увеличенное фото" crossOrigin="use-credentials" onError={()=>setUnavailablePhoto(viewedPhoto.id)} />}
        {viewedPhoto.text && <p>{splitReply(viewedPhoto.text).body}</p>}
      </Modal>}
      {menu && (menu.mobile ? (
        <Modal open onClose={() => setMenu(null)} title="Действия с сообщением" width={320} className="tg-actions-modal">
          <div className="tg-action-preview"><b>{authorName(menu.m)}</b><IconButton icon="x" label="Закрыть действия с сообщением" className="tg-action-close" onClick={() => setMenu(null)} /><span>{splitReply(menu.m.text || '').body || (menu.m.imageUrl ? 'Фото' : menu.m.card?.title || 'Сообщение')}</span></div>
          <div className="tg-menu tg-menu-sheet" role="menu" tabIndex={-1} aria-label="Действия с сообщением" onKeyDown={moveMenuFocus}>{menuActions}</div>
        </Modal>
      ) : (
        <div ref={menuRef} className="tg-menu" role="menu" tabIndex={-1} aria-label="Действия с сообщением" onKeyDown={moveMenuFocus}>
          {menuActions}
        </div>
      ))}
      <Modal open={manualCopy !== null} onClose={() => setManualCopy(null)} title="Скопируйте текст вручную" className="tg-copy-sheet" width={420}>
        <textarea className="trk-input" aria-label="Текст для копирования" ref={copyField} readOnly rows={4} value={manualCopy ?? ''} />
      </Modal>
      {remove.error && <FormError error={remove.error} />}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          const message = removing;
          setRemoving(null);
          void doRemove(message);
        }}
        title="Удалить сообщение?"
        text="Оно исчезнет у вас и у собеседника."
        confirmLabel="Удалить"
        variant="danger"
      />
      {conversation.blocked ? <output className="tg-blocked tg-blocked-summary">
        <span className="tg-state-icon" aria-hidden="true"><Icon name="lock" size={18} /></span>
        <span>Диалог заблокирован: писать в него нельзя.</span>
      </output> : (
        <form className={`tg-compose${reply ? ' replying' : ''}`} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {tooLong ? <div id={validationId}><FormError error={`Сократите сообщение на ${excess} ${plural(excess, 'символ', 'символа', 'символов')}.`} /></div> : error && <FormError error={error} />}
          {photoError && <FormError error={photoError} />}{validatingPhoto&&<output className="muted sm">Проверяем фото…</output>}
          {others.length > 0 && <Button type="button" variant="line" disabled={pending} onClick={() => {
            switchDraft();
            input.current?.focus({ preventScroll: true });
          }}>Другой черновик</Button>}
          {reply && (
            <div className="tg-reply">
              <Icon name="reply" />
              <span><b>{reply.author}</b><span>{reply.text}</span></span>
              <IconButton icon="x" label="Отменить ответ" onClick={() => { setReply(null); input.current?.focus({ preventScroll: true }); }} />
            </div>
          )}
          {attachedFile && <div className="tg-photo-preview">
            <img ref={previewRef} alt="Фото перед отправкой" onError={() => {setPhotoError('Не удалось открыть выбранное фото. Выберите другое.');setPhoto(null);}} />
            <span>{attachedFile.name}</span>
            <IconButton icon="x" label="Убрать фото" onClick={() => { photoSelection.current++;setValidatingPhoto(false);setPhoto(null); setPhotoError(''); input.current?.focus({ preventScroll: true }); }} />
          </div>}
          <div className={`tg-compose-row tr-chat-entry${(text.trim() || attachedFile) ? ' has-draft' : ''}`}>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="trk-sr" tabIndex={-1} aria-hidden="true" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
            <IconButton className="tg-attach" icon="plus" label="Прикрепить фото" disabled={pending || tooLong} onClick={() => fileInput.current?.click()} />
            <textarea ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
              aria-label="Сообщение" aria-invalid={tooLong || undefined} aria-describedby={tooLong ? validationId : undefined} placeholder="Сообщение" className="tg-input" onPointerDown={(e) => { e.currentTarget.dataset.pointerEntry = "true"; }}
              onBlur={(e) => { delete e.currentTarget.dataset.pointerEntry; }} />
            <IconButton type="submit" className="tg-send" icon={attachedFile && !text.trim() ? "check" : "send-up"} label={attachedFile && !text.trim() ? "Отправить фото" : "Отправить"} disabled={(!text.trim() && !attachedFile) || pending || validatingPhoto || tooLong} />
          </div>
        </form>
      )}
    </>
  );
}
