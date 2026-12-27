import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { RequireRole } from '../api/session';
import { SubscriptionNoticeEntry } from './subscription-notice-entry';

const PracticePage = lazy(() => import('../pages/student/practice'));
const FavoritesPage = lazy(() => import('../pages/student/favorites'));
const MyTutorsPage = lazy(() => import('../pages/student/tutors'));
const BookPage = lazy(() => import('../pages/student/book'));
const BookDonePage = lazy(() => import('../pages/student/done'));
const LessonsPage = lazy(() => import('../pages/student/lessons'));
const LessonPage = lazy(() => import('../pages/student/lesson'));
const AccountPage = lazy(() => import('../pages/student/account'));
const SettingsPage = lazy(() => import('../pages/student/settings'));
const ChatsPage = lazy(() => import('../pages/chats/list'));
const ChatPage = lazy(() => import('../pages/chats/view'));
const AssistantWorkspacePage = lazy(() => import('../pages/chats/assistant-workspace'));
const AssistantOverviewPage = lazy(() => import('../pages/chats/assistant-overview'));
const NewChatPage = lazy(() => import('../pages/chats/first-message'));
const HistoryPage = lazy(() => import('../pages/student/history'));
const ReviewPage = lazy(() => import('../pages/student/review'));
const ProblemPage = lazy(() => import('../pages/student/problem'));
const StudentDisputePage = lazy(() => import('../pages/student/dispute'));
const NotificationsPage = lazy(() => import('../pages/shared/notifications'));

const student = (page: React.ReactNode) => <RequireRole role="student">{page}</RequireRole>;

/** Кабинет ученика: запись, уроки, отзывы, платежи, уведомления, профиль. */
export const studentRoutes = (
  <>
    <Route path="/me/practice" element={student(<PracticePage />)} />
    <Route path="/me/history" element={student(<HistoryPage />)} />
    <Route path="/me/favorites" element={student(<FavoritesPage />)} />
    <Route path="/me/tutors" element={student(<MyTutorsPage />)} />
    <Route path="/book/:id" element={student(<BookPage />)} />
    <Route path="/book/:id/done" element={student(<BookDonePage />)} />
    <Route path="/me/lessons" element={student(<LessonsPage />)} />
    <Route path="/me/lessons/:id" element={student(<LessonPage />)} />
    <Route path="/me/lessons/:id/review" element={student(<ReviewPage />)} />
    <Route path="/me/lessons/:id/problem" element={student(<ProblemPage />)} />
    <Route path="/me/disputes/:id" element={student(<StudentDisputePage />)} />
    <Route path="/me/payments" element={<Navigate to="/me/lessons" replace />} />
    <Route path="/me/notifications" element={student(<NotificationsPage />)} />
    <Route path="/me/account" element={student(<SubscriptionNoticeEntry product="plus"><AccountPage /></SubscriptionNoticeEntry>)} />
    <Route path="/me/account/settings" element={student(<SettingsPage />)} />
    <Route path="/me/chats" element={student(<ChatsPage />)} />
    <Route path="/me/assistant" element={student(<AssistantOverviewPage />)} />
    <Route path="/me/chats/assistant" element={student(<AssistantWorkspacePage />)} />
    <Route path="/me/chats/new" element={<NewChatPage />} />
    <Route path="/me/chats/:id" element={student(<ChatPage />)} />
  </>
);
