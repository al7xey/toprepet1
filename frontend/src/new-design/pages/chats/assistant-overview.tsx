import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, Note, PageHeader, Skeleton } from '../../ui';
import { Link } from 'react-router-dom';
import './assistant-overview.css';

const conversation = '/me/chats/assistant';

/** The dock destination is deliberately not a full-screen messenger. It
 * performs only a history read until a student chooses to open a conversation. */
export default function AssistantOverview() {
  const { user } = useSession();
  const history = useQuery(user ? 'assistant-overview-history-' + user.id : null, () => api.listAssistantHistory());
  const recent = history.error ? [] : (history.data?.items ?? []).filter(thread => thread.title.trim() && thread.title !== 'Новый подбор').slice(0, 3);
  return <AppLayout role="student" narrow>
    <PageHeader title="ИИ-помощник" />
    <Card className="p-assistant-overview">
      <h2 className="trk-cardtitle">Разберите задание</h2>
      <p className="muted">Задайте вопрос, проверьте решение или разберите сложную тему.</p>
      <Button to={conversation} state={{ resumeAssistant: true }} block>Открыть чат</Button>
    </Card>
    {history.loading && !history.data ? <Card className="p-assistant-recent"><Skeleton height={44} /></Card> :
      history.error ? <Note tone="bad" action={<Button variant="line" size="s" onClick={history.reload}>Повторить</Button>}>Не удалось загрузить разговоры.</Note> : recent.length > 0 && (
        <Card as="section" className="p-assistant-recent">
          <h2 className="trk-cardtitle">Последние разговоры</h2>
          <ul>{recent.map(thread => <li key={thread.id}>
            <Link to={conversation} state={{ resumeAssistant: true, assistantThreadId: thread.id }}>
              <span>{thread.title}</span>
              <time dateTime={thread.updatedAt}>{new Date(thread.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</time>
            </Link>
          </li>)}</ul>
        </Card>
      )}
  </AppLayout>;
}
