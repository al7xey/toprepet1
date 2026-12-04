import { usePolling } from '../../lib/usePolling';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, NavLink, useLocation, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import type { Conversation, Message, Role } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { timeLabel } from '../../lib/format';
import { Avatar, BackLink, Button, ConfirmDialog, EmptyState, FormError, Icon, IconButton, Modal, PageHeader, Rows, SearchField, useToast, UnreadDot } from '../../ui';

type Side = Extract<Role, 'student' | 'tutor'>;

const LIST_POLL_MS = 10_000;
const THREAD_POLL_MS = 5_000;

const rowTime = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? timeLabel(iso) : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
};
function presenceLabel(c: Conversation) {
  return c.peerOnline ? 'онлайн' : 'не в сети';
}
const REPLY = '↩ ';
/** Ответ хранится в тексте первой строкой: «↩ Имя: цитата». */
function splitReply(text: string) {
  if (!text.startsWith(REPLY)) return { quote: null, body: text };
  const cut = text.indexOf('\n');
  return cut < 0 ? { quote: text.slice(REPLY.length), body: '' } : { quote: text.slice(REPLY.length, cut), body: text.slice(cut + 1) };
}
const dayKey = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return 'Сегодня';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

/** Сообщения как в мессенджере: слева список диалогов, справа переписка. На телефоне — два экрана с кнопкой «назад». */
export function Messenger({ role }: { role: Side }) {
  const { id } = useParams();
  const location = useLocation();
  const fromProfile = (location.state as { from?: string } | null)?.from;
  const profileBack = fromProfile && /^\/(me|tutor)\/account(?:\?|$)/.test(fromProfile) ? fromProfile : null;
  const base = role === 'tutor' ? '/tutor/chats' : '/me/chats';
  const chats = useQuery('chats', () => api.listConversations());
  const reloadChats = chats.reload;
  usePolling(reloadChats, LIST_POLL_MS);
  const all = chats.data ?? [];
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  useLayoutEffect(() => {
    if (!id) return;
    const root = document.documentElement;
    root.classList.add('trk-conversation-open');
    return () => { root.classList.remove('trk-conversation-open'); };
  }, [id]);
  const list = all.filter((c) => !q || c.peerName.toLowerCase().includes(q) || (c.lastMessage ?? '').toLowerCase().includes(q));
  return (
    <AppLayout role={role} chat={id ? 'thread' : 'list'}>
      <div className={`tg${id ? ' open' : ''}`}>
        <aside className="tg-list" aria-label="Диалоги">
          <div className="tg-list-head">
            <PageHeader title="Сообщения" back={!id && profileBack ? { to: profileBack, label: 'Профиль' } : undefined} />
            <div className="tg-tools">
              <SearchField value={query} onChange={setQuery} label="Поиск по сообщениям" placeholder="Поиск по имени или тексту" />
            </div>
          </div>
          {chats.error && <FormError error={chats.error} />}
          {chats.loading && !chats.data && <p className="muted tg-pad">Загружаем…</p>}
          {chats.data && all.length > 0 && list.length === 0 && <p className="muted tg-pad">Диалоги не найдены.</p>}
          {chats.data && all.length === 0 && (
            <div className="tg-pad">
              <EmptyState icon="chat" title="Сообщений пока нет"
                text={role === 'student' ? 'Напишите репетитору из его анкеты.' : 'Ученик пишет первым: когда это случится, диалог появится здесь.'}
                actions={role === 'student' ? <Button to="/teachers">Найти репетитора</Button> : undefined} />
            </div>
          )}
          <nav className="tg-rows">
            {list.map((c) => (
              <NavLink key={c.id} className={`tg-row${c.id === id ? ' on' : ''}`} to={`${base}/${c.id}`}>
                <span className="tg-row-avatar" aria-hidden="true">
                  <Avatar name={c.peerName} photo={c.peerPhoto} size={52} />
                </span>
                <span className="tg-row-link">
                  <span className="tg-row-text">
                    <b>{c.peerName}</b>
                    <span>{c.lastMessage || 'Диалог пока пуст'}</span>
                  </span>
                  {c.updatedAt && <time className="tg-row-time" dateTime={c.updatedAt}>{rowTime(c.updatedAt)}</time>}
                  {c.unread > 0 && <UnreadDot label="Непрочитано" />}
                </span>
              </NavLink>
            ))}
          </nav>
        </aside>
        <section className="tg-main">
          {id ? <Dialog key={id} id={id} role={role} base={base} initial={all.find((c) => c.id === id)} onRead={reloadChats} /> : (
            <div className="tg-placeholder"><Icon name="chat" /><span>Выберите диалог слева</span></div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}

function Dialog({ id, role, base, initial, onRead }: { id: string; role: Side; base: string; initial?: Conversation; onRead: () => void }) {
  const conversation = useQuery(`chat-${id}`, () => api.getConversation(id), initial);
  const c = conversation.data ?? initial;
  const tutorId = role === 'student' ? c?.tutorId : undefined;
  const profile = tutorId ? `/teachers/${tutorId}/` : undefined;
  const profileState = { back: `${base}/${id}` };
  const messages = useQuery(`messages-${id}`, () => api.listMessages(id));
  const [older, setOlder] = useState<Message[]>([]);
  const [hasOlder, setHasOlder] = useState(true);
  const previous = useRef<Message[]>([]);
  const reload = messages.reload;
  usePolling(reload, THREAD_POLL_MS);
  const mark = useMutation((throughMessageId: string) => api.markConversationRead(id, throughMessageId));
  const markRead = mark.run;
  const lastId = messages.data?.at(-1)?.id;
  useEffect(() => { if (lastId) void markRead(lastId).then(onRead); }, [lastId, markRead, onRead]);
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
      <header className="tg-head"><BackLink to={base} className="tg-back">Назад к списку</BackLink><b>Сообщения</b></header>
      <div className="tg-placeholder">
        <span>{conversation.error || 'Открываем диалог…'}</span>
        {conversation.error && <Button variant="line" onClick={conversation.reload}>Повторить</Button>}
      </div>
    </>
  );
  return (
    <>
      <header className="tg-head">
        <BackLink to={base} className="tg-back">Назад к списку</BackLink>
        {profile ? (
          <Link className="tg-peer" to={profile} state={profileState} aria-label={`Анкета: ${c.peerName}`}>
            <span className="tg-head-text"><b>{c.peerName}</b><small>{presenceLabel(c)}</small></span>
          </Link>
        ) : (
          <span className="tg-peer"><span className="tg-head-text"><b>{c.peerName}</b><small>{presenceLabel(c)}</small></span></span>
        )}
        {profile
          ? <Link className="tg-peer-avatar" to={profile} state={profileState} aria-label={`Профиль: ${c.peerName}`}><Avatar name={c.peerName} photo={c.peerPhoto} size={40} /></Link>
          : <Avatar name={c.peerName} photo={c.peerPhoto} size={40} />}
      </header>
      {(messages.error || history.error || mark.error) && <FormError error={messages.error ?? history.error ?? mark.error} />}
      <Thread conversation={c} list={list} older={hasOlder && Boolean(older.length || messages.data?.length === 100)} loadingOlder={history.pending} loadOlder={history.run} loading={messages.loading && !messages.data} onSent={(m) => { messages.setData((prev) => [...(prev ?? []), m]); onRead(); }} onRemoved={(removed) => { setOlder((prev) => prev.filter((m) => m.id !== removed)); messages.setData((prev) => (prev ?? []).filter((m) => m.id !== removed)); }} />
    </>
  );
}

function Thread({ conversation, list, loading, onSent, onRemoved, older, loadingOlder, loadOlder }: { conversation: Conversation; list: Message[]; loading: boolean; older: boolean; loadingOlder: boolean; loadOlder: () => Promise<unknown>; onSent: (m: Message) => void; onRemoved: (id: string) => void }) {
  const { user } = useSession();
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const send = useMutation((value: string) => api.sendMessage(conversation.id, value));
  const toast = useToast();
  const remove = useMutation(async (m: Message) => { await api.deleteMessage(conversation.id, m.id); return true; });
  const [menu, setMenu] = useState<{ m: Message; x: number; y: number; mobile: boolean } | null>(null);
  const [reply, setReply] = useState<{ author: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<Message | null>(null);
  const [vanishing, setVanishing] = useState<string[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);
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
  const openMenu = (m: Message, x: number, y: number) => {
    const w = 220; const h = 170;
    setMenu({ m, mobile: window.matchMedia('(max-width: 760px), (pointer: coarse)').matches, x: Math.max(8, Math.min(x, window.innerWidth - w - 8)), y: Math.max(8, Math.min(y, window.innerHeight - h - 8)) });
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
  useEffect(() => {
    if (!menu || menu.mobile) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(null); };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [menu]);
  const authorName = (m: Message) => (m.authorId === user?.id ? 'Вы' : conversation.peerName);
  const doReply = (m: Message) => { setReply({ author: authorName(m), text: splitReply(m.text ?? '').body || 'Фото' }); setMenu(null); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); };
  const doCopy = (m: Message) => { void navigator.clipboard?.writeText(splitReply(m.text ?? '').body).then(() => toast('Текст скопирован'), () => toast('Не удалось скопировать')); setMenu(null); };
  const doRemove = async (m: Message) => {
    setMenu(null);
    setVanishing((v) => [...v, m.id]);
    const [ok] = await Promise.all([remove.run(m), new Promise((r) => window.setTimeout(r, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 560))]);
    setVanishing((v) => v.filter((x) => x !== m.id));
    if (ok) onRemoved(m.id);
    else toast('Не удалось удалить сообщение', 'bad');
  };
  const fileInput = useRef<HTMLInputElement>(null);
  // фото сжимаем в браузере до отправки: не больше 1600 px по длинной стороне и около 0,8 МБ
  const sendPhoto = useMutation(async (file: File) => {
    return api.sendPhoto(conversation.id, file, text.trim() || undefined);
  });

  const preservingScroll = useRef(false);
  const followLatest = useRef(true);
  const latestMessage = list.at(-1)?.id;
  const previousPage = async () => {
    const node = scroller.current;
    if (!node) return;
    const top = node.scrollTop; const height = node.scrollHeight;
    preservingScroll.current = true;
    await loadOlder();
    requestAnimationFrame(() => { node.scrollTop = top + node.scrollHeight - height; preservingScroll.current = false; });
  };
  useLayoutEffect(() => {
    if (preservingScroll.current || !followLatest.current) return;
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [list.length, latestMessage]);

  // Keep the floating composer above the iOS keyboard, including viewport panning.
  useEffect(() => {
    const viewport = window.visualViewport;
    const composer = input.current;
    const frame = composer?.closest<HTMLElement>('.tg');
    if (!viewport || !composer || !frame) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (document.activeElement === composer && viewport.scale === 1) {
          frame.style.setProperty('--chat-height', `${viewport.height}px`);
          frame.style.setProperty('--chat-top', `${viewport.offsetTop}px`);
        } else {
          frame.style.removeProperty('--chat-height');
          frame.style.removeProperty('--chat-top');
        }
        if (followLatest.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      });
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    composer.addEventListener('focus', update);
    composer.addEventListener('blur', update);
    return () => {
      cancelAnimationFrame(raf);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      composer.removeEventListener('focus', update);
      composer.removeEventListener('blur', update);
      frame.style.removeProperty('--chat-height');
      frame.style.removeProperty('--chat-top');
    };
  }, [conversation.blocked]);
  useLayoutEffect(() => {
    const form = input.current?.closest('form');
    const main = form?.closest<HTMLElement>('.tg-main');
    if (!form || !main) return;
    const resize = () => {
      main.style.setProperty('--chat-composer-height', `${form.getBoundingClientRect().height}px`);
      if (followLatest.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(form);
    resize();
    return () => { observer.disconnect(); main.style.removeProperty('--chat-composer-height'); };
  }, [conversation.blocked]);
  const grow = () => {
    const node = input.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 140)}px`;
  };
  useLayoutEffect(grow, [text]);

  const submit = async () => {
    const value = text.trim();
    if (!value || send.pending) return;
    const quote = reply ? `${REPLY}${reply.author}: ${reply.text.replace(/\s+/g, ' ').slice(0, 90)}\n` : '';
    const sent = await send.run(quote + value);
    if (sent) { followLatest.current = true; setText(''); setReply(null); onSent(sent); input.current?.focus({ preventScroll: true }); }
  };
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    const sent = await sendPhoto.run(file);
    if (sent) { followLatest.current = true; setText(''); onSent(sent); }
    if (fileInput.current) fileInput.current.value = '';
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter отправляет, Shift+Enter — новая строка (как в Telegram)
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
  };

  const menuActions = menu && (
    <>
      {!conversation.blocked && <button type="button" role="menuitem" onClick={() => doReply(menu.m)}><Icon name="quote" />Ответить</button>}
      {menu.m.text && <button type="button" role="menuitem" onClick={() => doCopy(menu.m)}><Icon name="copy" />Копировать</button>}
      {menu.m.authorId === user?.id && <button type="button" role="menuitem" className="danger" onClick={() => { setRemoving(menu.m); setMenu(null); }}><Icon name="trash" />Удалить</button>}
    </>
  );
  return (
    <>
      <div className="tg-thread" ref={scroller} aria-live="polite" onScroll={(event) => {
        const node = event.currentTarget;
        followLatest.current = node.scrollHeight - node.clientHeight - node.scrollTop < 80;
      }}>
        {older && <Button variant="line" size="s" loading={loadingOlder} onClick={() => void previousPage()}>Предыдущие сообщения</Button>}
        {loading && <p className="muted tg-note">Загружаем сообщения…</p>}
        {!loading && list.length === 0 && <p className="tg-note">Напишите первое сообщение: представьтесь и расскажите, чем нужна помощь.</p>}
        {list.map((m, i) => {
          const prev = list[i - 1];
          const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
          const mine = m.authorId === user?.id;
          const joined = !newDay && m.kind !== 'event' && prev?.kind !== 'event' && prev?.authorId === m.authorId;
          return (
            <div key={m.id} className="tg-fragment">
              {newDay && <div className="tg-day"><span>{dayLabel(m.at)}</span></div>}
              {m.kind === 'event'
                ? <div className="tg-sys">{m.text}</div>
                : (
                  <div className={`tg-msg ${mine ? 'out' : 'in'}${joined ? ' joined' : ''}${menu?.m.id === m.id || pressedMessage === m.id ? ' selected' : ''}${m.imageUrl ? ' has-photo' : ''}${m.text || m.card ? ' has-caption' : ''}${vanishing.includes(m.id) ? ' dust' : ''}`} {...holdProps(m)}>
                    {m.imageUrl && <img className="tg-photo" src={m.imageUrl} crossOrigin="use-credentials" alt="Фото в сообщении" loading="lazy" onLoad={() => { if (followLatest.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }} />}
                    <div className="tg-message-body">
                      {m.card ? (
                        <div className="tg-card">
                          <b>{m.card.title}</b>
                          <Rows boxed rows={m.card.rows.map(([k, v]) => (k === 'Сообщение' || v.includes('\n') ? [k, v, 'block'] as [string, string, 'block'] : [k, v] as [string, string]))} />
                        </div>
                      ) : m.text && (() => { const { quote, body } = splitReply(m.text); return <span className="tg-text">{quote && <span className="tg-quote">{quote}</span>}{body}</span>; })()}
                      <small>{timeLabel(m.at)}{mine && <Icon name={m.read ? 'ticks' : 'tick'} />}</small>
                    </div>
                    <button type="button" className="tg-msg-more" aria-label="Действия с сообщением" onKeyDown={(event) => {
                      if (event.key === 'Delete' && mine) {
                        event.preventDefault();
                        setRemoving(m);
                      }
                    }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(m, r.left, r.bottom + 4); }}><Icon name="more" /></button>
                  </div>
                )}
            </div>
          );
        })}
      </div>
      {menu && (menu.mobile ? (
        <Modal open onClose={() => setMenu(null)} title="Действия с сообщением" width={360}>
          <div className="tg-action-preview"><b>{authorName(menu.m)}</b><span>{splitReply(menu.m.text || '').body || (menu.m.imageUrl ? 'Фото' : menu.m.card?.title || 'Сообщение')}</span></div>
          <div className="tg-menu tg-menu-sheet" role="menu" aria-label="Действия с сообщением">{menuActions}</div>
        </Modal>
      ) : (
        <div ref={menuRef} className="tg-menu" role="menu" aria-label="Действия с сообщением" style={{ left: menu.x, top: menu.y }}>
          {menuActions}
        </div>
      ))}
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
      {conversation.blocked ? <p className="tg-blocked">Диалог заблокирован: писать в него нельзя.</p> : (
        <form className="tg-compose" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {(send.error || sendPhoto.error) && <FormError error={send.error ?? sendPhoto.error} />}
          {reply && (
            <div className="tg-reply">
              <Icon name="quote" />
              <span><b>{reply.author}</b><span>{reply.text}</span></span>
              <IconButton icon="x" label="Отменить ответ" onClick={() => setReply(null)} />
            </div>
          )}
          <div className={`tg-compose-row${text.trim() ? ' has-draft' : ''}`}>
            <input ref={fileInput} type="file" accept="image/*" className="trk-sr" tabIndex={-1} aria-hidden="true" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
            <IconButton className="tg-attach" icon="attach" label="Прикрепить фото" disabled={sendPhoto.pending} onClick={() => fileInput.current?.click()} />
            <textarea ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
              aria-label="Сообщение" placeholder="Сообщение" className="tg-input" />
            <IconButton type="submit" className="tg-send" icon="arrow-up" label="Отправить" disabled={!text.trim() || send.pending} />
          </div>
        </form>
      )}
    </>
  );
}
