import { useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import type { Notification } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { Button, Card, EmptyState, FormError, Icon, IconButton, PageHeader, QueryView, UnreadDot, useToast } from '../../ui';

const ICON: Record<Notification['kind'], string> = { lesson: 'book', request: 'circle-check', message: 'chat-bubble', payment: 'card', review: 'star', system: 'info' };

/** Уведомления: уроки, заявки, сообщения, платежи, отзывы. Общая страница для ученика и репетитора. */
export default function NotificationsPage() {
  const { user } = useSession();
  const toast = useToast();
  const role = user?.role === 'tutor' ? 'tutor' : 'student';
  const list = useQuery(user ? `notes-page-${user.id}` : null, () => api.listNotifications());
  const { pathname } = useLocation();
  const title = useRef<HTMLHeadingElement>(null);
  const retry = () => {
    title.current?.focus();
    list.reload();
  };
  const readAll = useMutation(async () => { await api.markNotificationsRead(); return true; });
  const readOne = useMutation(async (id: string) => { await api.markNotificationRead(id); return true; });
  const [lastRead, setLastRead] = useState<string | null>(null);
  const localReadBusy = readAll.pending || readOne.pending || list.loading;
  const unread = list.data?.some((n) => !n.read) ?? false;
  const markAll = async () => {
    if (localReadBusy) return;
    // The trigger is disabled during the request and may disappear on success.
    title.current?.focus();
    readOne.reset();
    if (!(await readAll.run())) return;
    // The server might have received a new notification after applying the bulk update.
    window.dispatchEvent(new Event('tr:notes'));
  };
  const markUnlinked = async (id: string) => {
    if (localReadBusy) return;
    setLastRead(id);
    readAll.reset();
    if (!(await readOne.run(id))) return;
    title.current?.focus({ preventScroll: true });
    window.dispatchEvent(new Event('tr:notes'));
  };
  // открыв уведомление, считаем его прочитанным: точка пропадает сразу
  const open = (n: Notification) => {
    if (n.read) return;
    list.setData((prev) => (prev ?? []).map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    void api.markNotificationRead(n.id).then(() => window.dispatchEvent(new Event('tr:notes'))).catch(() => {
      list.setData((prev) => (prev ?? []).map((item) => item.id === n.id ? { ...item, read: false } : item));
      toast('Не удалось отметить уведомление прочитанным');
    });
  };
  return (
    <AppLayout role={role} notificationList={list}>
      <PageHeader title="Уведомления" titleRef={title} actions={unread ? <IconButton icon="checks" label="Прочитать все" disabled={localReadBusy} onClick={() => void markAll()} /> : undefined} />
      <FormError error={readAll.error} />
      <QueryView query={{ ...list, reload: retry }} empty={(items) => items.length === 0 ? <EmptyState icon="bell" title="Пока тихо" text="Здесь появятся ответы на заявки, подтверждения уроков и сообщения." /> : null}>
        {(items) => (
          <div className="trk-list">
            {[...items].sort((a, b) => b.at.localeCompare(a.at)).map((n) => {
              const body = (
                <>
                  <span className="trk-note-ic"><Icon name={ICON[n.kind]} /></span>
                  <span className="trk-note-text"><b>{n.title}{!n.read && <UnreadDot label="Непрочитанное" />}</b><span>{n.text}</span><small>{ago(n.at)}</small></span>
                </>
              );
              return (
                <Card key={n.id} pad="sm">
                  {n.link
                    ? <Link className="trk-note-row" to={n.link} state={{ from: pathname }} onClick={() => open(n)}>{body}</Link>
                    : <>
                      <div className="trk-note-row">{body}</div>
                      {!n.read && <div className="trk-actions">
                        <Button variant="line" size="s" aria-label={`Прочитать: ${n.title}`} aria-disabled={localReadBusy} onClick={() => void markUnlinked(n.id)}>Отметить прочитанным</Button>
                      </div>}
                      {!n.read && lastRead === n.id && <FormError error={readOne.error} />}
                    </>}
                </Card>
              );
            })}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
