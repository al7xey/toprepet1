import './student-workspace.css';
import './review-ui.css';
import {LessonQueryView} from '../shared/lesson-query-view';
import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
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
    <LessonQueryView query={lesson} role="student">{(item) => <LessonReview lesson={item} />}</LessonQueryView>
  </AppLayout>;
}

function LessonReview({ lesson }: { lesson: Lesson }) {
  const id = lesson.reviewId;
  const review = useQuery(id ? `review-${id}` : null, () => api.getReview(id!));
  const overview = `/me/lessons/${lesson.id}`;
  return <>
    <PageHeader title="Отзыв об уроке" back={{ to: overview, label: lessonTitle(lesson) }} lead={lessonWhenLabel(lesson.start)} />
    {lesson.status !== 'completed' || lesson.kind !== 'regular' ?
      <Note tone="plain" icon="info" action={<Button size="s" to={overview}>К уроку</Button>}>
        {lesson.kind === 'intro' ? 'После бесплатного знакомства отзыв оставить нельзя.'
          : lesson.status === 'confirmed' || lesson.status === 'pending' ? 'Отзыв можно оставить после проведённого занятия.'
          : 'Отзывы доступны только для завершённых занятий.'}
      </Note>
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
  const hasDraft=existing?rating!==existing.rating||text.trim()!==existing.text.trim():Boolean(rating||text.trim());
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
  const send = useMutation(async (stars: number, content: string) => {
    try {
      return existing
        ? await api.resubmitReview(lesson.id, stars, content)
        : await api.createReview(lesson.id, stars, content);
    } catch (error) {
      // После потери ответа сверяем именно отправленную редакцию. Запись не повторяем.
      if (error instanceof ApiError && error.status < 500 && error.status !== 409 && error.status !== 408) throw error;
      const id = existing?.id ?? (await api.getLesson(lesson.id).catch(() => null))?.reviewId;
      if (!id) throw error;
      const saved = await api.getReview(id).catch(() => null);
      if (saved?.id !== id || saved.lessonId !== lesson.id || saved.tutorId !== lesson.tutorId ||
          saved.rating !== stars || saved.text !== content ||
          saved.revision !== (existing ? (existing.revision ?? 1) + 1 : 1) ||
          (saved.status !== 'pending' && saved.status !== 'published')) throw error;
      return saved;
    }
  });
  const length = textLength(text);
  const textError = touched && (length < MIN ? `Напишите хотя бы ${MIN} символов` : length > MAX ? `Сократите текст до ${MAX} символов` : undefined);
  const submit = async () => {
    setAttempt((count) => count + 1);
    if (!rating || length < MIN || length > MAX) return;
    const saved = await send.run(rating, text.trim());
    if (saved) {
      drafts?.delete(key);
      if (!form.current) return; // Ученик уже ушёл со страницы.
      toast(saved.status === 'published' ? 'Ваш отзыв опубликован' : 'Спасибо! Отзыв отправлен на проверку');
      void navigate(`/me/lessons/${lesson.id}`);
    }
  };
  return <Card>
    {existing && <Note tone="info" icon="edit"><b>Модератор вернул отзыв на доработку.</b> {existing.rejectionNote ?? 'Отредактируйте текст и отправьте его повторно.'}</Note>}
    {hasDraft&&<Note tone="plain" icon="check">Черновик отзыва еще не отправлен.</Note>}
    <Person name={lesson.tutorName} photo={lesson.tutorPhoto} sub={lesson.subject} />
    <form ref={form} className="trk-form p-lesson-review" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <fieldset className="p-review-editable" aria-label="Оценка и текст отзыва" disabled={send.pending}>
      <RatingInput value={rating} onChange={(value) => update({ rating: value, text })} label="Как прошёл урок?" error={touched && !rating ? 'Поставьте оценку' : undefined} />
      <TextArea label="Ваш отзыв" rows={6} placeholder="Что понравилось, чему научились, что можно улучшить"
        value={text} onChange={(e) => update({ rating, text: e.target.value })} hint={`${length} символов. От ${MIN} до ${MAX}.`} error={textError || undefined} />
      </fieldset>
      <FormError error={send.error} />
      <div className="trk-actions">
        <Button type="submit" size="lg" loading={send.pending}>{existing ? 'Отправить исправленный отзыв' : 'Отправить отзыв'}</Button>
        <Button variant="fill" size="lg" disabled={send.pending} to={`/me/lessons/${lesson.id}`}>Позже</Button>
      </div>
    </form>
  </Card>;
}
