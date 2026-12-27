import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import type { Notification } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { usePolling } from '../../lib/usePolling';
import { Button, Card, EmptyState, FormError, Icon, IconButton, PageHeader, QueryView, UnreadDot, useToast } from '../../ui';

import './member-records.css';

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
  const [acknowledged, setAcknowledged] = useState<{ ids: ReadonlySet<string>; prior: Notification[] | undefined } | null>(null);
  // A new GET can discover unread notices that arrived after the POST. Keep
  // the old list while waiting, but don't offer a second already-confirmed write
  // if only the reconciliation request failed.
  if (acknowledged && !list.loading && !list.error && list.data !== acknowledged.prior) setAcknowledged(null);
  const afterRead = (ids: string[]) => {
    setAcknowledged({ ids: new Set(ids), prior: list.data });
    window.dispatchEvent(new Event('tr:notes'));
  };
  const failedRecheck = Boolean(acknowledged && list.error);
  const localReadBusy = readAll.pending || readOne.pending || list.loading || acknowledged !== null;
  const refreshBusy = useRef(list.loading);
  const linkedReads = useRef(0);
  useEffect(() => { refreshBusy.current = list.loading; }, [list.loading]);
  // New notice arrivals do not emit a browser event in this open tab. Refresh
  // only this visible page, without interfering with proof of a read mutation.
  usePolling(() => {
    if (!user || !list.data || list.error || localReadBusy || refreshBusy.current || linkedReads.current) return;
    refreshBusy.current = true;
    list.reload();
  }, 60_000);
  const unread = list.data?.some((n) => !n.read) ?? false;
  const markAll = async () => {
    if (localReadBusy || refreshBusy.current) return;
    // The trigger is disabled during the request and may disappear on success.
    title.current?.focus();
    readOne.reset();
    const ids = (list.data ?? []).filter(n => !n.read).map(n => n.id);
    if (!(await readAll.run())) return;
    afterRead(ids);
  };
  const markUnlinked = async (id: string) => {
    if (localReadBusy || refreshBusy.current) return;
    setLastRead(id);
    readAll.reset();
    if (!(await readOne.run(id))) return;
    title.current?.focus({ preventScroll: true });
    afterRead([id]);
  };
  // открыв уведомление, считаем его прочитанным: точка пропадает сразу
  const open = (n: Notification) => {
    if (n.read || acknowledged?.ids.has(n.id)) return;
    list.setData((prev) => (prev ?? []).map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    linkedReads.current++;
    void api.markNotificationRead(n.id).then(() => window.dispatchEvent(new Event('tr:notes'))).catch(() => {
      list.setData((prev) => (prev ?? []).map((item) => item.id === n.id ? { ...item, read: false } : item));
      toast('Не удалось отметить уведомление прочитанным');
    }).finally(() => { linkedReads.current--; });
  };
  return (
    <AppLayout role={role} notificationList={list}>
      <PageHeader title="Уведомления" titleRef={title} lead={role === 'student' && !list.loading && !list.error && unread ? 'Непрочитанных: ' + (list.data?.filter(n=>!n.read).length ?? 0) : undefined} actions={unread ? <IconButton icon="checks" label="Прочитать все" disabled={localReadBusy} onClick={() => void markAll()} /> : undefined} />
      <FormError error={readAll.error} />
      {failedRecheck && <Card><div className="trk-form">
        <div role="alert"><h2 className="trk-cardtitle">Отметка сохранена.</h2><p>Не удалось обновить список.</p></div>
        <Button onClick={retry}>Повторить</Button>
      </div></Card>}
      <QueryView query={{ ...list, error: failedRecheck ? null : list.error, reload: retry }} empty={(items) => items.length === 0 ? <EmptyState icon="bell" title="Пока тихо" text="Здесь появятся ответы на заявки, подтверждения уроков и сообщения." /> : null}>
        {(items) => (
          <ul className="mr-list mr-notice-list">
            {[...items].sort((a, b) => b.at.localeCompare(a.at)).map((n) => {
              const body = (
                <>
                  <span className="trk-note-ic"><Icon name={ICON[n.kind]} /></span>
                  <div className="mr-note-copy">
                    <h2 className="mr-title mr-note-title">{n.title}{!n.read && <UnreadDot label="Непрочитанное" />}</h2>
                    <p>{n.text}</p><time dateTime={n.at}>{ago(n.at)}</time>
                  </div>
                </>
              );
              return (
                <li key={n.id}>
                  <Card as="article" className="mr-notice">
                    {n.link
                      ? <Link className="mr-note-row" to={n.link} state={{ from: pathname }} onClick={() => open(n)}>{body}</Link>
                      : <>
                        <div className="mr-note-row">{body}</div>
                        {!n.read && <div className="mr-note-extras">
                          <Button variant="line" size="s" aria-label={`Прочитать: ${n.title}`} aria-disabled={localReadBusy} onClick={() => void markUnlinked(n.id)}>Отметить прочитанным</Button>
                          {lastRead === n.id && <FormError error={readOne.error} />}
                        </div>}
                      </>}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </QueryView>
    </AppLayout>
  );
}
