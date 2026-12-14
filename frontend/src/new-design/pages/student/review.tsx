import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson, Review } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { textLength } from '../../lib/request-limits';
import { Button, Card, FormError, Note, PageHeader, Person, QueryView, RatingInput, TextArea, lessonTitle, useToast } from '../../ui';
import { useReviewDrafts } from './review-drafts';

const MIN = 20;
const MAX = 2000;

/** Отзыв об уроке: новый или возвращённый автору на доработку. */
export default function ReviewPage() {
  const { id = '' } = useParams();
  const lesson = useQuery(`lesson-${id}`, () => api.getLesson(id));
  return <AppLayout role="student" narrow>
    <QueryView query={lesson}>{(item) => <LessonReview lesson={item} />}</QueryView>
  </AppLayout>;
}

function LessonReview({ lesson }: { lesson: Lesson }) {
  const id = lesson.reviewId;
  const review = useQuery(id ? `review-${id}` : null, () => api.getReview(id!));
  const overview = `/me/lessons/${lesson.id}`;
  return <>
    <PageHeader title="Отзыв об уроке" back={{ to: overview, label: lessonTitle(lesson) }} lead={lessonWhenLabel(lesson.start)} />
    {lesson.status !== 'completed' || lesson.kind !== 'regular' ?
      <Note tone="plain" icon="info" action={<Button size="s" to={overview}>К уроку</Button>}>Отзыв можно оставить после проведённого занятия.</Note>
      : id ? <QueryView query={review}>
          {(entry) => entry.status === 'rejected' ? <ReviewEditor key={JSON.stringify([entry.id, entry.revision])} lesson={lesson} existing={entry} /> :
            <Note tone="plain" icon="info" action={<Button size="s" to={overview}>К уроку</Button>}>
              {entry.status === 'published' ? 'Ваш отзыв опубликован.' : 'Ваш отзыв ждёт проверки.'}
            </Note>}
        </QueryView> : <ReviewEditor key={lesson.id} lesson={lesson} />}
  </>;
}

function ReviewEditor({ lesson, existing }: { lesson: Lesson; existing?: Review }) {
  const navigate = useNavigate();
  const toast = useToast();
  const drafts = useReviewDrafts();
  const key = JSON.stringify([lesson.id, existing?.id, existing?.revision]);
  const [{ rating, text }, setDraft] = useState(() => drafts?.get(key) ?? {
    rating: existing?.rating ?? 0, text: existing?.text ?? '',
  });
  const update = (next: { rating: number; text: string }) => {
    drafts?.set(key, next);
    setDraft(next);
  };
  const form = useRef<HTMLFormElement>(null);
  const [attempt, setAttempt] = useState(0);
  const touched = attempt > 0;
  useLayoutEffect(() => {
    if (!attempt) return;
    const target = form.current?.querySelector<HTMLElement>('.has-error input, .has-error textarea');
    target?.focus({ preventScroll: true });
    target?.closest('.field-row')?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [attempt]);
  const send = useMutation((stars: number, content: string) => existing
    ? api.resubmitReview(lesson.id, stars, content) : api.createReview(lesson.id, stars, content));
  const length = textLength(text);
  const textError = touched && (length < MIN ? `Напишите хотя бы ${MIN} символов` : length > MAX ? `Сократите текст до ${MAX} символов` : undefined);
  const submit = async () => {
    setAttempt((count) => count + 1);
    if (!rating || length < MIN || length > MAX) return;
    if (await send.run(rating, text.trim())) {
      drafts?.delete(key);
      toast('Спасибо! Отзыв отправлен на проверку');
      void navigate(`/me/lessons/${lesson.id}`);
    }
  };
  return <Card>
    {existing && <Note tone="info" icon="edit"><b>Модератор вернул отзыв на доработку.</b> {existing.rejectionNote ?? 'Отредактируйте текст и отправьте его повторно.'}</Note>}
    <Person name={lesson.tutorName} photo={lesson.tutorPhoto} sub={lesson.subject} />
    <form ref={form} className="trk-form" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <RatingInput value={rating} onChange={(value) => update({ rating: value, text })} label="Как прошёл урок?" error={touched && !rating ? 'Поставьте оценку' : undefined} />
      <TextArea label="Ваш отзыв" rows={6} placeholder="Что понравилось, чему научились, что можно улучшить"
        value={text} onChange={(e) => update({ rating, text: e.target.value })} hint={`${length} символов. От ${MIN} до ${MAX}.`} error={textError || undefined} />
      <FormError error={send.error} />
      <div className="trk-actions">
        <Button type="submit" size="lg" loading={send.pending}>{existing ? 'Отправить исправленный отзыв' : 'Отправить отзыв'}</Button>
        <Button variant="fill" size="lg" to={`/me/lessons/${lesson.id}`}>Позже</Button>
      </div>
    </form>
  </Card>;
}
