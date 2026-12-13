import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { ApiError } from '../../api/contract';
import { useSession } from '../../api/session';

type Reply = { author: string; text: string };
type Draft = { text: string; reply: Reply | null; pending: boolean; error: string | null };
const empty: Draft = { text: '', reply: null, pending: false, error: null };

function createDrafts() {
  const drafts = new Map<string, Draft>();
  const listeners = new Set<() => void>();
  const read = (id: string) => drafts.get(id) ?? empty;
  const change = (id: string, patch: Partial<Draft>) => {
    const next = { ...read(id), ...patch };
    if (next.text || next.reply || next.pending || next.error) drafts.set(id, next);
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

  const send = async <T,>(request: () => Promise<T>) => {
    const snapshot = drafts.read(id);
    if (snapshot.pending) return;
    drafts.change(id, { pending: true, error: null });
    try {
      const result = await request();
      const current = drafts.read(id);
      drafts.change(id, {
        pending: false,
        text: current.text === snapshot.text ? '' : current.text,
        reply: current.reply === snapshot.reply ? null : current.reply,
      });
      return result;
    } catch (reason) {
      const error = reason instanceof ApiError ? reason.message : 'Не удалось отправить сообщение. Проверьте соединение и попробуйте ещё раз.';
      drafts.change(id, { pending: false, error });
    }
  };

  return {
    ...draft, send,
    setText: (text: string) => drafts.change(id, { text, error: null }),
    setReply: (reply: Reply | null) => drafts.change(id, { reply }),
  };
}
