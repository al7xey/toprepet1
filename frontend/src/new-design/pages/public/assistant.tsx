import { homeQuery } from '../../lib/home-query';
import { GuestAssistant } from './guest-assistant';
import { Navigate, useLocation } from 'react-router-dom';
import { homeFor, useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, EmptyState, ErrorState, LoadingList, PageHeader } from '../../ui';

/** Ученики открывают приватную историю; гости пользуются отдельным текстовым чатом. */
export default function AssistantEntryPage() {
  const { user, checking, error, retry } = useSession();
  const { state } = useLocation();
  const assistant = '/me/chats/assistant';
  if (!checking && !error && user?.role === 'student') return <Navigate to={homeQuery(state) || typeof state?.studySearch === 'string' ? assistant : '/me/assistant'} state={{ homeQuery: homeQuery(state), studySearch: state?.studySearch }} replace />;
  return (
    <PublicLayout tight>
      <PageHeader title="ИИ-помощник" />
      {checking && <LoadingList rows={2} height={72} />}
      {!checking && error && <ErrorState text="Не удалось проверить вход. Повторите попытку, чтобы открыть чат." onRetry={retry} />}
      {!checking && !error && !user && <GuestAssistant initialText={homeQuery(state)} />}
      {!checking && !error && user && (
        <EmptyState icon="chat-round" title="ИИ-помощник доступен ученикам"
          text={user.role === 'tutor'
            ? 'Для подготовки уроков, упражнений и домашних заданий есть конструктор материалов Pro.'
            : 'Вы вошли как администратор. Для разбора задания нужен аккаунт ученика.'}
          actions={<Button to={user.role === 'tutor' ? '/tutor/pro-materials' : homeFor(user.role)}>{user.role === 'tutor' ? 'К материалам Pro' : 'К спорам'}</Button>} />
      )}
    </PublicLayout>
  );
}
