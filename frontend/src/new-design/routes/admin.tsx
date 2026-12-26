import '../pages/admin/admin-workspace.css';
import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { RequireRole } from '../api/session';

const ChatReportsPage = lazy(() => import('../pages/admin/chat-reports'));
const DocumentsPage = lazy(() => import('../pages/admin/documents'));
const DisputesPage = lazy(() => import('../pages/admin/disputes'));
const CancellationsPage = lazy(() => import('../pages/admin/cancellations'));
const ReviewsPage = lazy(() => import('../pages/admin/reviews'));
const SubscriptionsPage = lazy(() => import('../pages/admin/subscriptions'));
const MetricsPage = lazy(() => import('../pages/admin/metrics'));
const ProfilesPage = lazy(() => import('../pages/admin/profiles'));

const admin = (page: React.ReactNode) => <RequireRole role="admin">{page}</RequireRole>;

/** Админка поддержки: споры, отмены, отзывы и анкеты на проверке. */
export const adminRoutes = (
  <>
    <Route path="/admin/chat-reports" element={admin(<ChatReportsPage />)} />
    <Route path="/admin/documents" element={admin(<DocumentsPage />)} />
    <Route path="/admin" element={<Navigate to="/admin/disputes" replace />} />
    <Route path="/admin/disputes" element={admin(<DisputesPage />)} />
    <Route path="/admin/cancellations" element={admin(<CancellationsPage />)} />
    <Route path="/admin/reviews" element={admin(<ReviewsPage />)} />
    <Route path="/admin/subscriptions" element={admin(<SubscriptionsPage />)} />
    <Route path="/admin/metrics" element={admin(<MetricsPage />)} />
    <Route path="/admin/profiles" element={admin(<ProfilesPage />)} />
  </>
);
