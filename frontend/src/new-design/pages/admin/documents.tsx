import '../shared/workspace-records.css';
import { useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, EmptyState, PageHeader, QueryView } from '../../ui';
import { Document } from './document';
import { QueueAccessLost, queueAccessLost } from './queue-access';

export default function DocumentsPage() {
  const [params, setParams] = useSearchParams();
  const cursor = params.get('cursor') ?? '';
  const queue = useQuery('admin-documents-' + cursor, () =>
    api.adminDocuments(cursor),
  );
  const title = useRef<HTMLHeadingElement>(null);
  const retry = () => {
    title.current?.focus();
    queue.reload();
  };
  if (queueAccessLost(queue.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Проверка документов"/>
    <QueueAccessLost/>
  </AppLayout>;
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading" title="Проверка документов" titleRef={title} actions={<>
        {cursor && (
          <Button variant="line" onClick={() => setParams({})}>
            К началу очереди
          </Button>
        )}
        <Button variant="line" aria-disabled={queue.loading} aria-busy={queue.loading}
          onClick={() => { if (!queue.loading) queue.reload(); }}>
          {queue.loading ? 'Обновляем очередь…' : 'Обновить очередь'}
        </Button>
      </>} />
      <QueryView
        query={{ ...queue, reload: retry }}
        empty={(page) =>
          page.items.length ? null : (
            <EmptyState
              icon="doc"
              title={
                cursor
                  ? 'На этой странице документов нет'
                  : 'Документы проверены'
              }
            />
          )
        }
      >
        {(page) => (
          <div className="wr-records">
            {page.items.map((doc) => (
              <Card key={doc.id} className="admin-document-card">
                <p className="muted wr-record-author"><span>Репетитор:</span> <b>{doc.tutorName}</b></p>
                <Document
                  document={doc}
                  loadCurrent={async (id) => (await api.adminDocuments(cursor)).items.find((item) => item.id === id)}
                  onModerated={(next) =>
                    queue.setData((prev) => ({
                      items: (prev?.items ?? []).map((item) =>
                        item.id === next.id && item.revision <= next.revision ? { ...item, ...next } : item,
                      ),
                      nextCursor: prev?.nextCursor ?? null,
                    }))
                  }
                />
              </Card>
            ))}
            {page.nextCursor && <div className="trk-actions">
                <Button onClick={() => setParams({ cursor: page.nextCursor! })}>
                  Следующие документы
                </Button>
            </div>}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
