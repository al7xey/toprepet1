import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useSession } from '../../api/session';

type Draft = { text: string; rating: number };
const ReviewDrafts = createContext<Map<string, Draft> | null>(null);

// «Позже» не удаляет незаконченный отзыв. Не пишем личный текст на диск:
// при выходе, смене пользователя или перезагрузке вкладки он исчезает.
export function ReviewDraftsProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const drafts = useMemo(
    () => (user?.id ? new Map<string, Draft>() : null),
    [user?.id],
  );
  return (
    <ReviewDrafts.Provider value={drafts}>{children}</ReviewDrafts.Provider>
  );
}

export function useReviewDrafts() {
  return useContext(ReviewDrafts);
}
