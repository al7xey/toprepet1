import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api';
import { ApiError } from '../api/contract';
import { useSession } from '../api/session';
import type { Tutor } from '../api/types';

interface State { list?: Tutor[]; error: string | null; busy: ReadonlySet<string>; announcement: string }
const empty: State = { error: null, busy: new Set(), announcement: '' };

/** A new store per account; pending results cannot replace another student's data.
 * The application and its draft forms do not remount on an identity change. */
class Shortlist {
  private state = empty;
  private generation = 0;
  private listeners = new Set<() => void>();
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private patch(update: Partial<State>) {
    this.state = {...this.state, ...update};
    this.listeners.forEach(fn => fn());
  }
  invalidate = () => { ++this.generation; };
  reload = () => {
    const current = ++this.generation;
    this.patch({error: null});
    void api.listFavorites().then(value => {
      if (current === this.generation) this.patch({list: value});
    }, () => {
      if (current === this.generation) this.patch({list: undefined, error:'Не удалось загрузить избранное.'});
    });
  };
  set = async (tutor: Tutor, saved: boolean) => {
    if (this.state.busy.has(tutor.id)) return;
    this.patch({busy: new Set([...this.state.busy, tutor.id])});
    try {
      await api.setFavorite(tutor.id, saved);
      this.invalidate();
      const others = (this.state.list ?? []).filter(t => t.id !== tutor.id);
      this.patch({list: saved ? [tutor, ...others] : others, announcement: saved ? 'Репетитор в избранном' : 'Репетитор убран из избранного'});
    } catch (reason) {
      if (reason instanceof ApiError && [401,403,404].includes(reason.status)) this.reload();
      throw reason;
    } finally { this.patch({busy: new Set([...this.state.busy].filter(id => id !== tutor.id))}); }
  };
}
const Context = createContext<Shortlist | null>(null);
export function useFavorites() {
  const store = useContext(Context);
  const state = useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.snapshot ?? emptyState, emptyState);
  return store ? {...state, reload: store.reload, set: store.set} : null;
}
const noopSubscribe = () => () => {};
const emptyState = () => empty;

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const { pathname } = useLocation();
  const owner = user?.role === 'student' ? user.id : null;
  const store = useMemo(() => owner ? new Shortlist() : null, [owner]);
  const section = /^\/me\/favorites\/?$/u.test(pathname) ? 'favorites' :
    /^\/teachers(?:\/|$)/u.test(pathname) ? 'catalog' : null;
  useEffect(() => {
    if (!store || !section) return;
    store.reload();
    const refresh = () => { if (!document.hidden && !store.snapshot().busy.size) store.reload(); };
    window.addEventListener('focus', refresh);
    return () => { store.invalidate(); window.removeEventListener('focus', refresh); };
  }, [store, section]);
  return <Context.Provider value={store}>{children}{store && <Announcement />}</Context.Provider>;
}
function Announcement() {
  const state = useFavorites();
  return <output className="trk-sr">{state?.announcement}</output>;
}
