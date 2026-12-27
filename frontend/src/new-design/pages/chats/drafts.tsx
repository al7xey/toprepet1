import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { ApiError } from '../../api/contract';
import { useSession } from '../../api/session';

type Reply = { author: string; text: string };
type Content = { text: string; reply: Reply | null; requestId: string | null };
type Draft = Content & { pending: boolean; error: string | null; others: Content[]; photo: File | null };
const empty: Draft = { text: '', reply: null, requestId: null, pending: false, error: null, others: [], photo: null };

function createDrafts() {
  const drafts = new Map<string, Draft>();
  const listeners = new Set<() => void>();
  const read = (id: string) => drafts.get(id) ?? empty;
  const change = (id: string, patch: Partial<Draft>) => {
    const next = { ...read(id), ...patch };
    if (next.text || next.reply || next.photo || next.pending || next.error || next.others.length) drafts.set(id, next);
    else drafts.delete(id);
    listeners.forEach((notify) => notify());
  };
  return {
    read, change,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

const DraftContext = createContext<ReturnType<typeof createDrafts> | null>(null);

// Черновики живут только в памяти вкладки до выхода. Смена диалога не должна
// терять текст или снимать блокировку, пока ответ на отправку ещё в пути.
export function ChatDraftsProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const drafts = useMemo(() => user?.id ? createDrafts() : null, [user?.id]);
  return <DraftContext.Provider value={drafts}>{children}</DraftContext.Provider>;
}

export function useChatDraft(id: string) {
  const drafts = useContext(DraftContext);
  if (!drafts) throw new Error('ChatDraftsProvider missing');
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.read(id), () => empty);

  const send = async <T,>(request: (requestId?: string) => Promise<T>, withPhoto = false) => {
    const snapshot = drafts.read(id);
    if (snapshot.pending) return;
    // A key belongs to a draft, not to the click, text value, or conversation.
    const requestId = snapshot.requestId ?? (withPhoto ? null : crypto.randomUUID());
    drafts.change(id, { pending: true, error: null, requestId });
    try {
      const result = await request(requestId ?? undefined);
      const current = drafts.read(id);
      const text = current.text === snapshot.text ? '' : current.text;
      const reply = current.reply === snapshot.reply ? null : current.reply;
      const [next, ...rest] = current.others;
      drafts.change(id, !text && !reply && next
        ? { pending: false, ...next, others: rest }
        : { pending: false, text, reply, requestId: null });
      return result;
    } catch (reason) {
      const detail = reason instanceof ApiError ? reason.message : 'Не удалось подтвердить отправку. Проверьте соединение.';
      const error = withPhoto ? detail + ' Проверьте переписку. Если фото нет, выберите его заново.' : detail;
      const current = drafts.read(id);
      // Пока ждали ответ, человек мог начать следующее сообщение. Сохраняем
      // обе версии с их цитатами, но не повторяем отправку автоматически.
      const failed = { text: snapshot.text, reply: snapshot.reply, requestId };
      if (failed.text.trim() && (current.text !== failed.text || current.reply !== failed.reply)) {
        const reply = current.reply === failed.reply ? null : current.reply;
        drafts.change(id, current.text || reply
          ? { pending: false, error, reply, others: [failed, ...current.others] }
          : { pending: false, error, ...failed });
      } else {
        drafts.change(id, { pending: false, error, requestId });
      }
    }
  };

  return {
    ...draft, send,
    switchDraft: () => {
      const { text, reply, requestId, others, pending } = drafts.read(id);
      const [next, ...rest] = others;
      if (!next || pending) return;
      if (text || reply) rest.push({ text, reply, requestId });
      drafts.change(id, { ...next, others: rest, error: null });
    },
    setText: (text: string) => drafts.change(id, { text, error: null, requestId: null }),
    setReply: (reply: Reply | null) => drafts.change(id, { reply, requestId: null }),
    setPhoto: (photo: File | null) => drafts.change(id, { photo }),
  };
}
