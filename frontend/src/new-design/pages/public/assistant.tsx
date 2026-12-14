import { Navigate } from 'react-router-dom';
import { homeFor, useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, EmptyState, PageHeader } from '../../ui';

/** Вход в помощника: ученики попадают в чат, остальным объясняем, что нужно сделать. */
export default function AssistantEntryPage() {
  const { user, checking } = useSession();
  const assistant = '/me/chats/assistant';
  const next = new URLSearchParams({ next: assistant });
  if (user?.role === 'student') return <Navigate to={assistant} replace />;
  return (
    <PublicLayout tight>
      <PageHeader title="Ai-репет" />
      {!checking && !user && (
        <EmptyState icon="chat-round" title="Войдите, чтобы поговорить с Ai-репетом"
          text="Ai-репет помнит ваш разговор, поэтому ему нужен аккаунт ученика."
          actions={<><Button to={`/login?${next}`}>Войти</Button><Button to={`/signup?${next}`} variant="line">Зарегистрироваться</Button></>} />
      )}
      {user && (
        <EmptyState icon="chat-round" title="Ai-репет доступен ученикам"
          text={user.role === 'tutor'
            ? 'Составить план занятия с Ai-репетом можно в карточке завершённого урока.'
            : 'Вы вошли как администратор. Для разбора задания нужен аккаунт ученика.'}
          actions={<Button to={homeFor(user.role)}>{user.role === 'tutor' ? 'К урокам' : 'К спорам'}</Button>} />
      )}
    </PublicLayout>
  );
}
