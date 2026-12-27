import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import {chatDate,chatFullTime} from '../../lib/chat-date';
import { Button, Note, PageHeader, Skeleton } from '../../ui';
import { AssistantPanel } from './assistant';
import './assistant-overview.css';

const conversation = '/me/chats/assistant';

export default function AssistantOverview() {
  const { user } = useSession();
  const history = useQuery(user ? 'assistant-overview-history-' + user.id : null, () => api.listAssistantHistory());
  const recent = (history.data?.items ?? []).filter(thread => thread.title.trim() && thread.title !== 'Новый подбор').slice(0, 3);
  return <AppLayout role="student">
    <div className="p-assistant-overview">
      <PageHeader title="ИИ-помощник" lead={api.mode === 'mock' ? 'Подберите репетитора по предмету. Для длинного разговора разверните чат.' : 'Задайте вопрос по заданию или найдите репетитора. Для длинного разговора разверните чат.'} />
      <section className="assistant-workspace as-compact-window" aria-label="Компактный чат">
        <div className="tg-main">
          {history.loading && !history.data ? <Skeleton height={160} /> :
            <AssistantPanel compact latest={history.data?.items[0]?.id} onChangeHistory={history.reload} />}
        </div>
      </section>
      {history.error ? <Note tone="bad" action={<Button variant="line" size="s" onClick={history.reload}>Повторить</Button>}>Не удалось загрузить разговоры.</Note> : recent.length > 0 && (
        <section className="p-assistant-recent">
          <h2 className="trk-cardtitle">Последние разговоры</h2>
          <ul>{recent.map(thread => <li key={thread.id}>
            <Link to={conversation} state={{ resumeAssistant: true, assistantThreadId: thread.id }}>
              <span>{thread.title}</span>
              <time dateTime={thread.updatedAt} title={chatFullTime(thread.updatedAt,user?.timezone)}>{chatDate(thread.updatedAt,user?.timezone)}</time>
            </Link>
          </li>)}</ul>
        </section>
      )}
    </div>
  </AppLayout>;
}
