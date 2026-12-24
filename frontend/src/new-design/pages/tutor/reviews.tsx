import { ReviewByline } from '../shared/workspace-records';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Review } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { REVIEW_REPLY_LIMIT, textLength } from '../../lib/request-limits';
import { Button, Card, EmptyState, FormError, PageHeader, QueryView, TextArea, useToast } from '../../ui';

/** Отзывы о репетиторе: можно ответить один раз. Видны только опубликованные. */
export default function TutorReviewsPage() {
  const reviews = useQuery('my-reviews', () => api.listMyReviews());
  return (
    <AppLayout role="tutor" narrow>
      <PageHeader title="Отзывы" />
      <QueryView query={reviews} empty={(items) => items.every((r) => r.status !== 'published') ? <EmptyState icon="star" title="Отзывов пока нет" text="Ученики могут оставить отзыв после урока или двусторонней переписки. Отзывы публикуются после проверки." /> : null}>
        {(items) => (
          <div className="trk-list">
            {items.filter((r) => r.status === 'published').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => <ReviewItem key={r.id} review={r} onChange={(next) => reviews.setData((prev) => (prev ?? []).map((x) => (x.id === next.id ? next : x)))} />)}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}

function ReviewItem({ review, onChange }: { review: Review; onChange: (r: Review) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const length = textLength(text);
  const tooLong = length > REVIEW_REPLY_LIMIT;
  const canSend = length > 0 && !tooLong;
  const actions = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLFormElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const reply = useMutation(async () => {
    try {
      return await api.replyReview(review.id, text.trim());
    } catch (error) {
      // A lost response or another tab can leave a published answer behind. Never replay the POST.
      if (error instanceof ApiError && error.status < 500 && error.status !== 409) throw error;
      const saved = await api.getReview(review.id).catch(() => null);
      if (saved?.id !== review.id || saved.status !== 'published' || !saved.reply) throw error;
      return saved;
    }
  });
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    const target = result.current ?? editor.current?.querySelector('textarea') ?? actions.current?.querySelector('button');
    target?.focus();
  }, [open, review.reply]);
  const toggle = () => {
    reply.reset();
    restoreFocus.current = true;
    setOpen(!open);
  };
  const send = async () => {
    if (reply.pending || !canSend) return;
    const done = await reply.run();
    // Keep focus on another review if the tutor moved on during a slow request.
    const stillHere = document.activeElement === document.body || editor.current?.contains(document.activeElement);
    if (!done) {
      if (stillHere) editor.current?.querySelector('textarea')?.focus();
      return;
    }
    restoreFocus.current = Boolean(stillHere);
    onChange(done);
    setOpen(false);
    if (done.reply === text.trim()) toast('Ответ опубликован');
    else toast('На этот отзыв уже ответили. Показываем опубликованный ответ.', 'info');
  };
  return (
    <Card as="article" className="wr-review">
      <ReviewByline author={review.authorName} note={review.authorNote} date={ago(review.createdAt)} rating={review.rating} />
      <p className="wr-review-text">{review.text}</p>
      {review.reply ? <div ref={result} className="trk-reply" tabIndex={-1}><b>Ваш ответ</b><p className="cap">{review.reply}</p></div> : open ? (
        <form ref={editor} className="trk-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <TextArea readOnly={reply.pending} label="Ответ на отзыв" rows={3} value={text}
            hint="Ответ появится в вашей анкете. Изменить его после публикации нельзя."
            labelAction={<span className="muted sm" aria-label={`Символов: ${length} из ${REVIEW_REPLY_LIMIT}`}>{length}/{REVIEW_REPLY_LIMIT}</span>}
            error={tooLong ? `Ответ слишком длинный. Максимум ${REVIEW_REPLY_LIMIT} символов.` : undefined}
            onChange={(e) => { setText(e.target.value); if (reply.error) reply.reset(); }} />
          <FormError error={reply.error} />
          <div className="trk-actions"><Button type="submit" size="s" loading={reply.pending} disabled={!canSend}>Опубликовать ответ</Button><Button size="s" variant="fill" disabled={reply.pending} onClick={toggle}>Отмена</Button></div>
        </form>
      ) : <div ref={actions} className="trk-actions"><Button size="s" variant="line" onClick={toggle}>Ответить</Button></div>}
    </Card>
  );
}
