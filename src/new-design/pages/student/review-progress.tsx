import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { Button, Note } from '../../ui';

export function StudentReviewProgress({ lesson }: { lesson: Lesson }) {
  const id = lesson.reviewId;
  const status = useQuery(id ? `review-${id}` : null, () => api.getReview(id!));
  const edit = `/me/lessons/${lesson.id}/review`;
  if (!id) return <Note tone="info" icon="star" action={<Button size="s" to={edit}>Оставить отзыв</Button>}>Как прошёл урок? Ваш отзыв поможет другим ученикам.</Note>;
  if (status.data?.status === 'rejected') return <Note tone="info" icon="star" action={<Button size="s" to={edit}>Исправить отзыв</Button>}>Отзыв вернули на доработку.</Note>;
  if (status.data?.status === 'published') return <Note tone="ok" icon="star">Ваш отзыв опубликован в анкете репетитора.</Note>;
  if (status.data?.status === 'pending') return <Note tone="plain" icon="star">Спасибо за отзыв! Сейчас он ждёт проверки.</Note>;
  if (status.error) return <Note tone="plain" icon="star" action={<Button size="s" onClick={status.reload}>Повторить</Button>}>Не удалось проверить статус отзыва.</Note>;
  return null;
}
