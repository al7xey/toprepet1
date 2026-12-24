import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { Button, FormError, Modal, SelectField, TextArea } from '../../ui';

export function ChatReview({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const review = useQuery(open ? 'chat-review-' + id : null, () => api.chatReview!(id));
  const [text, setText] = useState('');
  const [rating, setRating] = useState('5');
  const save = useMutation(async () => {
    const result = await api.chatReview!(id, { rating: Number(rating), text }, review.data?.status === 'rejected');
    review.setData(result);
  });
  useEffect(() => {
    setOpen(false);
    setText('');
    setRating('5');
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (review.data?.status === 'rejected') {
      setText(review.data.text);
      setRating(String(review.data.rating));
    }
  }, [review.data?.id, review.data?.revision, review.data?.status, review.data?.text, review.data?.rating]);
  const editable = !review.data || review.data.status === 'rejected';
  return <>
    <div className="tg-feedback"><Button size="s" variant="line" aria-label="Оставить отзыв о преподавателе" onClick={() => setOpen(true)}>Оставить отзыв</Button></div>
    <Modal open={open} onClose={() => setOpen(false)} title="Общались на TopRepet">
      <div className="trk-form">
        <p>Оцените общение после ответа преподавателя. Отзыв появится после проверки. Эта отметка подтверждает переписку.</p>
        {review.loading && <output>Загрузка…</output>}
        {review.error && <FormError error={review.error} />}
        {!review.loading && !review.error && <>
          {review.data && <p>{review.data.status === 'pending' ? 'Отзыв на проверке' : review.data.status === 'published' ? 'Отзыв опубликован' : review.data.rejectionNote}</p>}
          {editable ? <>
            <SelectField label="Оценка" value={rating} options={['5', '4', '3', '2', '1']} onChange={e => setRating(e.target.value)} />
            <TextArea label="Как прошло общение?" rows={4} value={text} onChange={e => setText(e.target.value)} />
            <Button loading={save.pending} disabled={!text.trim()} onClick={() => void save.run()}>Отправить на проверку</Button>
          </> : <p>{review.data?.text}</p>}
          {save.error && <FormError error={save.error} />}
        </>}
      </div>
    </Modal>
  </>;
}
