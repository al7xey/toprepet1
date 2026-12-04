import { Navigate } from 'react-router-dom';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, EmptyState, PageHeader } from '../../ui';

/** Вход в помощника: ученики попадают в чат, остальным объясняем, что нужно сделать. */
export default function AssistantEntryPage() {
  const { user, checking } = useSession();
  if (user?.role === 'student') return <Navigate to="/me/chats/assistant" replace />;
  return (
    <PublicLayout tight>
      <PageHeader title="Помощник по подбору" />
      {!checking && !user && (
        <EmptyState icon="chat-round" title="Войдите, чтобы пользоваться помощником"
          text="Помощник сохраняет историю разговоров и подборов, поэтому ему нужен ваш аккаунт ученика."
          actions={<><Button to="/login">Войти</Button><Button to="/signup" variant="line">Зарегистрироваться</Button></>} />
      )}
      {user && (
        <EmptyState icon="chat-round" title="Подбор доступен ученикам"
          text="Репетиторы и администраторы пользуются разделом уроков. Репетитор может составить план занятия с помощником в карточке завершённого урока."
          actions={<Button to="/tutor/lessons">К урокам</Button>} />
      )}
    </PublicLayout>
  );
}
