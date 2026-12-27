import "./tutor-workspace.css";
import {useTutorViewState} from "./tutor-view-state";
import { ReviewByline } from '../shared/workspace-records';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Review } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago } from '../../lib/format';
import { REVIEW_REPLY_LIMIT, textLength } from '../../lib/request-limits';
import { Button, Card, EmptyState, FormError, Note, PageHeader, QueryView, TextArea, useToast } from '../../ui';

/** Отзывы о репетиторе: можно ответить один раз. Видны только опубликованные. */
export default function TutorReviewsPage() {
  const [view,setView]=useTutorViewState('reviews-unanswered');
  const unanswered=view==='yes';
  const setUnanswered=(v:boolean)=>setView(v?'yes':'');
  const reviews = useQuery('my-reviews', () => api.listMyReviews());
  const listRef=useRef<HTMLDivElement>(null),filterRef=useRef<HTMLDivElement>(null),focusNext=useRef(false);
  useLayoutEffect(()=>{
    if(!focusNext.current)return;
    focusNext.current=false;
    const target=listRef.current?.querySelector<HTMLButtonElement>('button[data-review-reply]')??filterRef.current?.querySelector<HTMLButtonElement>('button');
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest',behavior:'instant'});
  },[reviews.data]);
  return (
    <AppLayout role="tutor" narrow>
      <PageHeader title="Отзывы" />
      <QueryView query={{...reviews,data:reviews.error?undefined:reviews.data}} empty={(items) => items.every((r) => r.status !== 'published') ? <EmptyState icon="star" title="Отзывов пока нет" text="Ученики могут оставить отзыв после урока или двусторонней переписки. Отзывы публикуются после проверки." /> : null}>
        {(items) => {
          const published=items.filter(r=>r.status==='published').sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
          const pending=published.filter(r=>!r.reply);
          return <>
            {(published.length>1 || unanswered) && <div ref={filterRef} className="p-tutor-list-tools">
              <output className="muted sm">Без ответа: {pending.length} из {published.length}</output>
              <Button size="s" variant="line" aria-pressed={unanswered} onClick={()=>setUnanswered(!unanswered)}>Без ответа</Button>
            </div>}
            {unanswered&&!pending.length && <Note tone="plain" action={<Button variant="line" size="s" onClick={()=>setUnanswered(false)}>Все отзывы</Button>}>На все опубликованные отзывы вы уже ответили.</Note>}
            <div ref={listRef} className="trk-list">{(unanswered?pending:published).map(r=><ReviewItem key={r.id} review={r} onChange={(next,focus)=>{if(next.reply&&unanswered&&focus)focusNext.current=true;reviews.setData(prev=>(prev??[]).map(x=>x.id===next.id?next:x));}}/>)}</div>
          </>;
        }}
      </QueryView>
    </AppLayout>
  );
}

function ReviewItem({ review, onChange }: { review: Review; onChange: (r: Review, focus:boolean) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const length = textLength(text);
  const tooLong = length > REVIEW_REPLY_LIMIT;
  const canSend = length > 0 && !tooLong;
  const actions = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLFormElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const readCurrent = async () => {
    const saved = await api.getReview(review.id).catch(() => null);
    return saved?.id === review.id && saved.tutorId === review.tutorId && saved.status === 'published' ? saved : null;
  };
  const check = useMutation(readCurrent);
  const reply = useMutation(async () => {
    try {
      const saved = await api.replyReview(review.id, text.trim());
      if (saved?.id === review.id && saved.tutorId === review.tutorId && saved.status === 'published' && saved.reply) return saved;
    } catch (error) {
      if (error instanceof ApiError && error.status < 500 && error.status !== 409) throw error;
    }
    // A lost response or another tab can leave a published answer behind.
    // Do not invite another write until reading the original review succeeds.
    return readCurrent();
  });
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    const target = result.current ?? (uncertain ? editor.current?.querySelector('button') : editor.current?.querySelector('textarea')) ?? actions.current?.querySelector('button');
    target?.focus();
  }, [open, review.reply, uncertain]);
  const toggle = () => {
    reply.reset();
    restoreFocus.current = true;
    setOpen(!open);
  };
  const settle = (done: Review | null | undefined) => {
    // Keep focus on another review if the tutor moved on during a slow request.
    const stillHere = document.activeElement === document.body || editor.current?.contains(document.activeElement);
    if (done === undefined) {
      if (stillHere) editor.current?.querySelector('textarea')?.focus();
      return; // Definitive validation failure; editing remains possible.
    }
    if (!done) {
      if (!uncertain) restoreFocus.current = Boolean(stillHere);
      setUncertain(true);
      return;
    }
    restoreFocus.current = Boolean(stillHere);
    setUncertain(false);
    onChange(done,Boolean(stillHere));
    if (!done.reply) {
      toast('Ответ не опубликован. Можно попробовать еще раз.', 'info');
      if (!uncertain && stillHere) editor.current?.querySelector('textarea')?.focus();
      return;
    }
    setOpen(false);
    if (done.reply === text.trim()) toast('Ответ опубликован');
    else toast('На этот отзыв уже ответили. Показываем опубликованный ответ.', 'info');
  };
  const send = async () => {
    if (reply.pending || uncertain || !canSend) return;
    settle(await reply.run());
  };
  const recheck = async () => {
    if (!uncertain || check.pending) return;
    settle(await check.run());
  };
  return (
    <Card as="article" className="wr-review">
      <ReviewByline author={review.authorName} note={review.authorNote} date={ago(review.createdAt)} rating={review.rating} />
      <p className="wr-review-text">{review.text}</p>
      {review.reply ? <div ref={result} className="trk-reply" tabIndex={-1}><b>Ваш ответ</b><p className="cap">{review.reply}</p></div> : open ? (
        <form ref={editor} className="trk-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <TextArea readOnly={reply.pending || uncertain} label="Ответ на отзыв" rows={3} value={text}
            hint="Ответ появится в вашей анкете. Изменить его после публикации нельзя."
            labelAction={<span className="muted sm" aria-label={`Символов: ${length} из ${REVIEW_REPLY_LIMIT}`}>{length}/{REVIEW_REPLY_LIMIT}</span>}
            error={tooLong ? `Ответ слишком длинный. Максимум ${REVIEW_REPLY_LIMIT} символов.` : undefined}
            onChange={(e) => { setText(e.target.value); if (reply.error) reply.reset(); }} />
          {uncertain ? <>
            <FormError error="Не удалось проверить публикацию. Ответ мог быть сохранен." />
            <div className="trk-actions"><Button size="s" loading={check.pending} onClick={() => void recheck()}>Проверить публикацию</Button></div>
          </> : <>
            <FormError error={reply.error} />
            <div className="trk-actions"><Button type="submit" size="s" loading={reply.pending} disabled={!canSend}>Опубликовать ответ</Button><Button size="s" variant="fill" disabled={reply.pending} onClick={toggle}>{text.trim()?'Свернуть':'Отмена'}</Button></div>
          </>}
        </form>
      ) : <div ref={actions} className="trk-actions"><Button data-review-reply size="s" variant="line" onClick={toggle}>{text.trim()?'Продолжить ответ':'Ответить'}</Button>{text.trim()&&<span className="muted sm">Черновик не опубликован</span>}</div>}
    </Card>
  );
}
