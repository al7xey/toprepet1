import { ReviewByline } from '../shared/workspace-records';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Review } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { QueueAccessLost, queueAccessLost } from './queue-access';
import { Button, Card, EmptyState, FormError, PageHeader, QueryView, TextArea, useToast } from '../../ui';

/** Очередь отзывов: опубликовать или вернуть автору. */
export default function AdminReviewsPage() {
  const queue = useQuery('admin-reviews', () => api.adminReviewQueue());
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const changed = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (changed.current === null) return;
    // После удаления — к следующему автору, а не к кнопке публикации чужого отзыва.
    const authors = list.current?.querySelectorAll<HTMLElement>('[data-review-author]');
    const next = authors?.[changed.current] ?? authors?.[authors.length - 1] ?? title.current;
    changed.current = null;
    // Пока ждали ответ, администратор мог перейти к соседней карточке.
    const active = document.activeElement;
    if (active instanceof HTMLElement && list.current?.contains(active)) {
      active.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      return;
    }
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: 'center' });
  }, [queue.data]);

  if (queueAccessLost(queue.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Отзывы на проверке" />
    <QueueAccessLost />
  </AppLayout>;
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading" title="Отзывы на проверке" titleRef={title} actions={!queue.error && <Button variant="line" aria-busy={queue.loading} aria-disabled={queue.loading}
        onClick={() => { if (!queue.loading) queue.reload(); }}>{queue.loading ? 'Обновляем очередь…' : 'Обновить очередь'}</Button>} />
      <QueryView query={queue} empty={(items) => items.length === 0 ? <EmptyState icon="star" title="Очередь пуста" text="Здесь появятся отзывы учеников, ожидающие проверки." /> : null}>
        {(items) => (
          <div className="trk-list" ref={list}>
            {items.map((r, index) => <Item key={r.id + ':' + r.revision} review={r} onResult={(next) => {
              changed.current = index;
              queue.setData((prev) => next.status === 'pending'
                ? (prev ?? []).map((x) => x.id === r.id ? { ...x, ...next } : x)
                : (prev ?? []).filter((x) => x.id !== r.id));
            }} />)}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}

function Item({ review, onResult }: { review: Review & { tutorName?: string }; onResult: (next: Review) => void }) {
  const toast = useToast();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const fieldId = useId();
  const actions = useRef<HTMLDivElement>(null);
  const restore = useRef(false);
  const [checkOnly, setCheckOnly] = useState(false);
  const moderate = useMutation(async (approve: boolean | null) => {
    let failure: unknown;
    if (approve !== null) {
      try {
        return await api.adminModerateReview(review.id, approve, note, review.revision);
      } catch (error) {
        if (error instanceof ApiError && [401, 403].includes(error.status)) throw error;
        failure = error;
      }
    }

    // Другая вкладка могла принять решение или ответ на POST мог потеряться.
    // Сверяем только этот отзыв: не стираем замечания к соседним карточкам.
    const current = await api.getReview(review.id).catch(() => null);
    if (!current) {
      setCheckOnly(true);
      throw new ApiError('Не удалось проверить статус отзыва. Проверьте его перед решением.');
    }
    setCheckOnly(false);
    if (current.status === 'pending' && current.revision === review.revision) {
      throw failure ?? new ApiError('Отзыв всё ещё ждёт проверки. Выберите решение.');
    }
    return current;
  });
  const act = async (approve: boolean | null) => {
    const next = await moderate.run(approve);
    if (!next) return;
    onResult(next);
    if (next.status === 'pending') toast('Автор обновил отзыв. Проверьте новый текст.', 'info');
    else toast(next.status === 'published' ? 'Отзыв опубликован' : 'Отзыв возвращён автору');
  };

  useLayoutEffect(() => {
    if (checkOnly || (!returning && moderate.error)) {
      const button = actions.current?.querySelector<HTMLButtonElement>('button');
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: 'center' });
      return;
    }
    if (returning) {
      const field = document.getElementById(fieldId);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center' });
    } else if (restore.current) {
      restore.current = false;
      actions.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus();
    }
  }, [returning, fieldId, moderate.error, checkOnly]);

  return (
    <Card as="article" className="wr-review">
      <ReviewByline author={review.authorName} note={review.authorNote} date={ago(review.createdAt)} rating={review.rating} focusable />
      <p className="cap"><b>Репетитор:</b> {review.tutorName || review.tutorId}</p>
      <p className="wr-review-text">{review.text}</p>
      {moderate.error && <div id={fieldId + '-error'}><FormError error={moderate.error} /></div>}
      {returning && <TextArea id={fieldId} label="Что нужно исправить" value={note} maxLength={500}
        readOnly={moderate.pending || checkOnly} aria-describedby={moderate.error ? fieldId + '-error' : undefined}
        onChange={(e) => { moderate.reset(); setNote(e.target.value); }} />}
      <div className="trk-actions" ref={actions}>
        {checkOnly ? <Button size="s" onClick={() => void act(null)} loading={moderate.pending}>Проверить статус</Button> : returning ? <>
          <Button size="s" variant="line" className="trk-step-back" onClick={() => { restore.current = true; moderate.reset(); setNote(''); setReturning(false); }} disabled={moderate.pending}>Назад</Button>
          <Button size="s" onClick={() => void act(false)} disabled={!note.trim()} loading={moderate.pending}>Вернуть на доработку</Button>
        </> : <>
          <Button size="s" onClick={() => void act(true)} loading={moderate.pending}>Опубликовать</Button>
          <Button size="s" variant="fill" onClick={() => { moderate.reset(); setReturning(true); }} disabled={moderate.pending}>Нужна доработка</Button>
        </>}
      </div>
    </Card>
  );
}
