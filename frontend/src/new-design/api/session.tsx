import { createContext, startTransition, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from './index';
import {clearFirstMessageDraft} from '../lib/first-message-draft';
import { retainAssistantResume } from '../lib/assistant-resume';
import {dropClaim} from '../lib/guest-test-claim';
import { clearOnboardingDraft } from '../lib/onboarding-draft';
import { bookingAuthContinuation } from '../lib/catalog-return';
import { ApiError } from './contract';
import { ErrorState, LoadingList, PageHeader } from '../ui/kit';
import { RouteLoading } from '../ui/route-status';
import {useRouteShell} from '../layout/route-shell-context';
import type { Role, User } from './types';

type UserSettingsPatch = Partial<Pick<User, 'name' | 'timezone' | 'photo'>>;

interface Session {
  user: User | null;
  /** true, пока не выяснили, вошёл ли пользователь. */
  checking: boolean;
  error: string | null;
  retry: () => void;
  setUser: (user: User | null) => void;
  patchUserSettings: (id: User['id'], patch: UserSettingsPatch) => void;
  logout: () => Promise<void>;
}

const SessionContext = createContext<Session>({ user: null, checking: true, error: null, retry: () => {}, setUser: () => {}, patchUserSettings: () => {}, logout: async () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const epoch = useRef(0);
  const acceptUser = useCallback((next: User | null) => {
    retainAssistantResume(next?.role === 'student' ? next.id : null);
    epoch.current += 1;
    setUser(next); setError(null); setChecking(false);
  }, []);
  // Profile endpoints return a full snapshot, which may predate another update.
  const patchUserSettings = useCallback((id: User['id'], patch: UserSettingsPatch) => {
    setUser((current) => current?.id === id ? { ...current, ...patch } : current);
  }, []);
  const retry = useCallback(() => {
    epoch.current += 1;
    setChecking(true); setError(null); setAttempt((value) => value + 1);
  }, []);
  useEffect(() => {
    let alive = true;
    const current = ++epoch.current;
    const active = () => alive && current === epoch.current;
    api.me().then((u) => { if (active()) { retainAssistantResume(u?.role === 'student' ? u.id : null); setUser(u); } }).catch((reason) => {
      if (active()) setError(reason instanceof ApiError ? reason.message : 'Не удалось проверить вход. Проверьте соединение и повторите попытку.');
    }).finally(() => { if (active()) setChecking(false); });
    return () => { alive = false; };
  }, [attempt]);
  const logout = useCallback(async () => { await api.logout(); clearFirstMessageDraft();dropClaim();clearOnboardingDraft(); startTransition(() => { navigate('/', { replace: true }); acceptUser(null); }); }, [acceptUser, navigate]);
  const value = useMemo(() => ({ user, checking, error, retry, setUser: acceptUser, patchUserSettings, logout }), [user, checking, error, retry, acceptUser, patchUserSettings, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);

/** Домашний раздел кабинета для роли. */
export const homeFor = (role: Role) => (role === 'tutor' ? '/tutor/account' : role === 'admin' ? '/admin/disputes' : '/me/account');

/** Пускает только вошедших с нужной ролью; остальных отправляет на вход и возвращает обратно после него. */
export function RequireRole({ role, children }: { role: Role | Role[]; children: ReactNode }) {
  const { user, checking, error, retry } = useSession();
  const location = useLocation();
  const shell=useRouteShell();
  if (checking || error) return <main id="main" tabIndex={-1} className="trh-main trk-session-state"><PageHeader title={checking ? 'Проверяем вход…' : 'Вход в кабинет'} />{checking ? <LoadingList rows={2} /> : <ErrorState text={error!} onRetry={retry} />}</main>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}
    state={bookingAuthContinuation(location.pathname, location.search, location.state)} replace />;
  const roles = Array.isArray(role) ? role : [role];
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  // The role check owns its own landmark. Mount a fresh boundary only once
  // the role is known: otherwise React hides the old session-check main
  // while the outer fallback mounts a second main with the same id.
  return shell ? <>{children}</> : <Suspense key={location.pathname} fallback={<RouteLoading />}>{children}</Suspense>;
}
