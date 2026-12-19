import { GuestAssistant } from './guest-assistant';
import { Navigate } from 'react-router-dom';
import { homeFor, useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, EmptyState, PageHeader } from '../../ui';

/** Вход в помощника: ученики попадают в чат, остальным объясняем, что нужно сделать. */
export default function AssistantEntryPage() {
  const { user, checking } = useSession();
  const assistant = '/me/chats/assistant';
  if (user?.role === 'student') return <Navigate to={assistant} replace />;
  return (
    <PublicLayout tight>
      <PageHeader title="ИИ-помощник" />
      {!checking && !user && (
        <GuestAssistant />
      )}
      {user && (
        <EmptyState icon="chat-round" title="ИИ-помощник доступен ученикам"
          text={user.role === 'tutor'
            ? 'Составить план занятия с ИИ-помощником можно в карточке завершённого урока.'
            : 'Вы вошли как администратор. Для разбора задания нужен аккаунт ученика.'}
          actions={<Button to={homeFor(user.role)}>{user.role === 'tutor' ? 'К урокам' : 'К спорам'}</Button>} />
      )}
    </PublicLayout>
  );
}
