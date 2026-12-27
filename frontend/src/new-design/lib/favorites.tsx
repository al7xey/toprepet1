import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api';
import { ApiError } from '../api/contract';
import { useSession } from '../api/session';
import type { Tutor } from '../api/types';

interface State { list?: Tutor[]; error: string | null; loading: boolean; busy: ReadonlySet<string>; announcement: string }
const empty: State = { error: null, loading:false, busy: new Set(), announcement: '' };

/** A new store per account; pending results cannot replace another student's data.
 * The application and its draft forms do not remount on an identity change. */
export class Shortlist {
  private state = empty;
  private generation = 0;
  private refreshAfterWrite = false;
  private listeners = new Set<() => void>();
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private patch(update: Partial<State>) {
    this.state = {...this.state, ...update};
    this.listeners.forEach(fn => fn());
  }
  invalidate = () => { ++this.generation; if(this.state.loading)this.patch({loading:false}); };
  reload = () => {
    if (this.state.busy.size) {this.refreshAfterWrite=true;return;}
    if(this.state.loading)return;
    const current = ++this.generation;
    this.patch({error: null, loading:true});
    void api.listFavorites().then(value => {
      if (current === this.generation) this.patch({list: value, loading:false});
    }, () => {
      if (current === this.generation) this.patch({list: undefined, error:'Не удалось загрузить избранное.', loading:false});
    });
  };
  set = async (tutor: Tutor, saved: boolean) => {
    if (this.state.busy.has(tutor.id)) return;
    if(this.state.loading){this.refreshAfterWrite=true;this.invalidate();}
    this.patch({busy: new Set([...this.state.busy, tutor.id])});
    const apply = (value: Tutor | undefined) => {
      this.invalidate();
      const others = (this.state.list ?? []).filter(t => t.id !== tutor.id);
      if(this.state.list) this.patch({list: value ? [value,...others] : others});
      this.patch({announcement: saved ? 'Репетитор в избранном' : 'Репетитор убран из избранного'});
    };
    try {
      await api.setFavorite(tutor.id, saved);
      apply(saved ? tutor : undefined);
    } catch (reason) {
      const uncertain = !(reason instanceof ApiError) || reason.status===408 || reason.status>=500;
      if(uncertain) {
        // A lost response may follow a committed write. Read once; never submit it again.
        const actual = await api.listFavorites().catch(()=>null);
        const item = actual?.find(value=>value.id===tutor.id);
        if(actual && !!item===saved) {apply(item); return;}
        if(actual){
          this.invalidate();
          if(this.state.list){
            const others=this.state.list.filter(t=>t.id!==tutor.id);
            this.patch({list:item?[item,...others]:others});
          }
        } else this.refreshAfterWrite=true;
      }
      if (reason instanceof ApiError && [401,403,404].includes(reason.status)) this.refreshAfterWrite=true;
      throw reason;
    } finally {
      this.patch({busy: new Set([...this.state.busy].filter(id => id !== tutor.id))});
      if(!this.state.busy.size && this.refreshAfterWrite) {
        this.refreshAfterWrite=false;this.invalidate();this.reload();
      }
    }
  };
}
const GUEST_KEY = 'toprepet.guest-favorites';

function readGuestFavorites(): Tutor[] {
  try {
    const raw = window.localStorage.getItem(GUEST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is Tutor => Boolean(item && typeof item.id === 'string')) : [];
  } catch {
    return [];
  }
}

function writeGuestFavorites(items: Tutor[]) {
  try { window.localStorage.setItem(GUEST_KEY, JSON.stringify(items)); }
  catch { /* ignore storage quota / private mode */ }
}

class GuestShortlist {
  private state: State;
  private listeners = new Set<() => void>();
  constructor() {
    this.state = { list: typeof window !== 'undefined' ? readGuestFavorites() : [], error: null, loading: false, busy: new Set(), announcement: '' };
  }
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  invalidate = () => {};
  reload = () => {
    this.state = { ...this.state, list: readGuestFavorites(), error: null, loading: false };
    this.listeners.forEach(fn => fn());
  };
  set = async (tutor: Tutor, saved: boolean) => {
    const others = (this.state.list ?? []).filter(t => t.id !== tutor.id);
    const next = saved ? [tutor, ...others] : others;
    writeGuestFavorites(next);
    this.state = { ...this.state, list: next, announcement: saved ? 'Репетитор в избранном' : 'Репетитор убран из избранного' };
    this.listeners.forEach(fn => fn());
  };
}

type ShortlistLike = Pick<Shortlist, 'snapshot' | 'subscribe' | 'reload' | 'set' | 'invalidate'>;
const Context = createContext<ShortlistLike | null>(null);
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
  const owner = user ? (user.role === 'student' ? user.id : null) : 'guest';
  const store = useMemo<ShortlistLike | null>(() => {
    if (owner === 'guest') return new GuestShortlist();
    return owner ? new Shortlist() : null;
  }, [owner]);
  const section = /^\/me\/favorites\/?$/u.test(pathname) ? 'favorites' :
    /^\/teachers(?:\/|$)/u.test(pathname) ? 'catalog' :
    /^\/(?:ready\/?|for-repetitor\/?)?$/u.test(pathname) ? 'showcase' : null;
  useEffect(() => {
    if (!store || !section) return;
    store.reload();
    const refresh = () => { if (!document.hidden && !store.snapshot().busy.size) store.reload(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { store.invalidate(); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [store, section]);
  return <Context.Provider value={store}>{children}{store && <Announcement />}</Context.Provider>;
}
function Announcement() {
  const state = useFavorites();
  return <output className="trk-sr">{state?.announcement}</output>;
}
