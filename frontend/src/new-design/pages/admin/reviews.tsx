import { useId, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Review } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { Button, Card, EmptyState, FormError, PageHeader, QueryView, Stars, TextArea, useToast } from '../../ui';

/** Очередь отзывов: опубликовать или вернуть автору. */
export default function AdminReviewsPage() {
  const queue = useQuery('admin-reviews', () => api.adminReviewQueue());
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const removed = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (removed.current === null) return;
    // После удаления — к следующему автору, а не к кнопке публикации чужого отзыва.
    const authors = list.current?.querySelectorAll<HTMLElement>('[data-review-author]');
    const next = authors?.[removed.current] ?? authors?.[authors.length - 1] ?? title.current;
    removed.current = null;
    next?.focus();
  }, [queue.data]);

  return (
    <AppLayout role="admin">
      <PageHeader title="Отзывы на проверке" titleRef={title} />
      <QueryView query={queue} empty={(items) => items.length === 0 ? <EmptyState icon="star" title="Очередь пуста" text="Новые отзывы появятся здесь после урока." /> : null}>
        {(items) => (
          <div className="trk-list" ref={list}>
            {items.map((r, index) => <Item key={r.id} review={r} onDone={() => {
              removed.current = index;
              queue.setData((prev) => (prev ?? []).filter((x) => x.id !== r.id));
            }} />)}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}

function Item({ review, onDone }: { review: Review & { tutorName?: string }; onDone: () => void }) {
  const toast = useToast();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const fieldId = useId();
  const actions = useRef<HTMLDivElement>(null);
  const restore = useRef(false);
  const moderate = useMutation((approve: boolean) => api.adminModerateReview(review.id, approve, note, review.revision));
  const act = async (approve: boolean) => { if (await moderate.run(approve)) { onDone(); toast(approve ? 'Отзыв опубликован' : 'Отзыв возвращён автору'); } };

  useLayoutEffect(() => {
    if (returning) {
      const field = document.getElementById(fieldId);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center' });
    } else if (restore.current) {
      restore.current = false;
      actions.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus();
    }
  }, [returning, fieldId, moderate.error]);

  return (
    <Card>
      <div className="trk-exrow"><div><b data-review-author tabIndex={-1}>{review.authorName}</b><br /><span className="muted">{review.authorNote} · {ago(review.createdAt)}</span></div><Stars value={review.rating} label /></div>
      <p className="cap"><b>Репетитор:</b> {review.tutorName || review.tutorId}</p>
      <p className="cap">{review.text}</p>
      {moderate.error && <div id={fieldId + '-error'}><FormError error={moderate.error} /></div>}
      {returning && <TextArea id={fieldId} label="Что нужно исправить" value={note} maxLength={500}
        readOnly={moderate.pending} aria-describedby={moderate.error ? fieldId + '-error' : undefined}
        onChange={(e) => { moderate.reset(); setNote(e.target.value); }} />}
      <div className="trk-actions" ref={actions}>
        {returning ? <>
          <Button size="s" onClick={() => void act(false)} disabled={!note.trim()} loading={moderate.pending}>Вернуть на доработку</Button>
          <Button size="s" variant="fill" onClick={() => { restore.current = true; moderate.reset(); setNote(''); setReturning(false); }} disabled={moderate.pending}>Назад</Button>
        </> : <>
          <Button size="s" icon="check" onClick={() => void act(true)} loading={moderate.pending}>Опубликовать</Button>
          <Button size="s" variant="fill" onClick={() => { moderate.reset(); setReturning(true); }} disabled={moderate.pending}>Нужна доработка</Button>
        </>}
      </div>
    </Card>
  );
}
