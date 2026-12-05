import { lazy } from 'react';
import { Route } from 'react-router-dom';
import type { ReactNode } from 'react';
import { RequireRole, useSession } from '../api/session';

const FeedPage = lazy(() => import('../pages/requests/feed'));
const NewRequestPage = lazy(() => import('../pages/requests/new'));
const MyRequestsPage = lazy(() => import('../pages/requests/mine'));
const RequestDetailPage = lazy(() => import('../pages/requests/detail'));

const student = (page: React.ReactNode) => <RequireRole role="student">{page}</RequireRole>;

/** Гость заполняет заявку без входа, вошедшему нужна роль ученика. */
function GuestOrStudent({ children }: { children: ReactNode }) {
  const { user, checking, error } = useSession();
  return !user && !checking && !error ? <>{children}</> : <RequireRole role="student">{children}</RequireRole>;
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
