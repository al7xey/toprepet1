import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, ErrorState, MissingRecord } from '../../ui';

/** Открывает диалог с репетитором из анкеты (создаёт, если его ещё нет). */
export default function NewChatPage() {
  const origin = useLocation().state?.from;
  const from = typeof origin === 'string' && (origin === '/me/tutors' || /^\/me\/lessons\/[^/?#]+\/?$/.test(origin)) ? origin : undefined;
  // A denied or gone conversation should return to the same validated origin
  // as an opened conversation, rather than losing the pupil's lesson or roster.
  const recovery = from ? { to: from, action: from === '/me/tutors' ? 'К моим репетиторам' : 'К уроку' }
    : { to: '/teachers', action: 'К каталогу' };
  const [params] = useSearchParams();
  const tutor = params.get('tutor') ?? '';
  const chat = useQuery(tutor ? `open-chat-${tutor}` : null, () => api.openConversation(tutor));
  if (chat.data) return <Navigate to={`/me/chats/${chat.data.id}`} state={from ? { from } : undefined} replace />;
  return (
    <AppLayout role="student" narrow>
      {!tutor ? <EmptyState icon="chat" title="Не выбран репетитор" text="Откройте анкету репетитора и нажмите «Написать»." actions={<Button to="/teachers">Найти репетитора</Button>} />
        : chat.status === 404 || chat.status === 403 ? <MissingRecord title="Переписка недоступна" {...recovery} />
        : chat.error ? <ErrorState text={chat.error} onRetry={chat.reload} />
          : <EmptyState icon="clock" title="Открываем диалог…" />}
    </AppLayout>
  );
}
