import { lazy, Suspense } from 'react';
import { Route } from 'react-router-dom';
import type { ReactNode } from 'react';
import { RequireRole, useSession } from '../api/session';
import { RouteLoading } from '../ui/route-status';
import {useRouteShell} from '../layout/route-shell-context';

const FeedPage = lazy(() => import('../pages/requests/feed'));
const NewRequestPage = lazy(() => import('../pages/requests/new'));
const MyRequestsPage = lazy(() => import('../pages/requests/mine'));
const RequestDetailPage = lazy(() => import('../pages/requests/detail'));

const student = (page: React.ReactNode) => <RequireRole role="student">{page}</RequireRole>;

/** Гость заполняет заявку без входа, вошедшему нужна роль ученика. */
function GuestOrStudent({ children }: { children: ReactNode }) {
  const { user, checking, error } = useSession();
  const shell=useRouteShell();
  // A guest also transitions from the session-check main to a lazy page.
  // Mount its boundary afresh instead of suspending an already visible main.
  return !user && !checking && !error
    ? shell ? <>{children}</> : <Suspense fallback={<RouteLoading />}>{children}</Suspense>
    : <RequireRole role="student">{children}</RequireRole>;
}

/** Заявки: общая лента, создание и отклики для ученика. */
export const requestRoutes = (
  <>
    <Route path="/requests" element={<RequireRole role={['student', 'tutor']}><FeedPage /></RequireRole>} />
    <Route path="/me/requests" element={student(<MyRequestsPage />)} />
    <Route path="/me/requests/new" element={<GuestOrStudent><NewRequestPage /></GuestOrStudent>} />
    <Route path="/me/requests/:id" element={student(<RequestDetailPage />)} />
  </>
);
