import { useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Review } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { Button, Card, EmptyState, FormError, PageHeader, QueryView, Stars, TextArea, useToast } from '../../ui';

/** Очередь отзывов: опубликовать или отклонить. Опубликованный отзыв сразу меняет рейтинг репетитора. */
export default function AdminReviewsPage() {
  const queue = useQuery('admin-reviews', () => api.adminReviewQueue());
  return (
    <AppLayout role="admin">
      <PageHeader title="Отзывы на проверке" />
      <QueryView query={queue} empty={(items) => items.length === 0 ? <EmptyState icon="star" title="Очередь пуста" text="Новые отзывы появятся здесь после урока." /> : null}>
        {(items) => <div className="trk-list">{items.map((r) => <Item key={r.id} review={r} onDone={() => queue.setData((prev) => (prev ?? []).filter((x) => x.id !== r.id))} />)}</div>}
      </QueryView>
    </AppLayout>
  );
}

function Item({ review, onDone }: { review: Review & { tutorName?: string }; onDone: () => void }) {
  const toast = useToast();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const moderate = useMutation((approve: boolean) => api.adminModerateReview(review.id, approve, note, review.revision));
  const act = async (approve: boolean) => { if (await moderate.run(approve)) { onDone(); toast(approve ? 'Отзыв опубликован' : 'Отзыв возвращён автору'); } };
  return (
    <Card>
      <div className="trk-exrow"><div><b>{review.authorName}</b><br /><span className="muted">{review.authorNote} · {ago(review.createdAt)}</span></div><Stars value={review.rating} label /></div>
      <p className="cap"><b>Репетитор:</b> {review.tutorName || review.tutorId}</p>
      <p className="cap">{review.text}</p>
      <FormError error={moderate.error} />
      {returning && <TextArea label="Что нужно исправить" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}
      <div className="trk-actions">
        {returning ? <>
          <Button size="s" onClick={() => void act(false)} disabled={!note.trim()} loading={moderate.pending}>Вернуть на доработку</Button>
          <Button size="s" variant="fill" onClick={() => { moderate.reset(); setNote(''); setReturning(false); }} disabled={moderate.pending}>Назад</Button>
        </> : <>
          <Button size="s" icon="check" onClick={() => void act(true)} loading={moderate.pending}>Опубликовать</Button>
          <Button size="s" variant="fill" onClick={() => setReturning(true)} disabled={moderate.pending}>Нужна доработка</Button>
        </>}
      </div>
    </Card>
  );
}
