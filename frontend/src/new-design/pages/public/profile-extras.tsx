import type { Ref } from 'react';
import { api, type Tutor } from '../../api';
import { useQuery } from '../../api/hooks';
import { plural } from '../../lib/format';
import { QueryView, Section } from '../../ui';

/** Бесплатные тематические материалы репетитора. Раздела нет, пока нет ни одного материала. */
export function MaterialsSection({ tutorId }: { tutorId: string }) {
  const materials = useQuery(`materials-${tutorId}`, () => api.listTutorMaterials(tutorId));
  if (!materials.data?.length) return null;
  return (
    <>
      <hr className="rule" />
      <Section title="Бесплатные материалы">
        <div className="pf-materials">
          {materials.data.map((m) => (
            <details key={m.id} className="pf-material">
              <summary><b>{m.title}</b>{m.subject && <span className="muted">{m.subject}</span>}</summary>
              <p>{m.body}</p>
            </details>
          ))}
        </div>
      </Section>
    </>
  );
}

/** Show only reports already published by moderation; never derive public names or text from a private lesson. */
export function ReviewsSection({ tutor, sectionRef }: { tutor: Tutor; sectionRef: Ref<HTMLElement> }) {
  const reviews = useQuery(`reviews-${tutor.id}`, () => api.getTutorReviews(tutor.id));
  const rating = tutor.reviewsCount && tutor.rating != null
    ? tutor.rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : null;
  return (
    <>
      <hr className="rule" />
      <Section title="Отзывы" id="profile-reviews" className="trh-pf-reviews" ref={sectionRef} tabIndex={-1}>
        {Boolean(rating) && <p><b>{rating} из 5</b> · {tutor.reviewsCount} {plural(tutor.reviewsCount, 'отзыв', 'отзыва', 'отзывов')}</p>}
        <QueryView query={reviews} empty={(items) => items.some((item) => item.status === 'published') ? null : <p className="muted">Пока нет отзывов</p>}>
          {(items) => <ul className="pf-reviews">{items.filter((item) => item.status === 'published').map((item) => (
            <li key={item.id} className="rowline"><article>
              <b>{item.authorName || 'Ученик'} · {item.rating} из 5</b>
              <p>{item.text}</p>
              {item.reply && <p><b>Ответ репетитора:</b> {item.reply}</p>}
            </article></li>
          ))}</ul>}
        </QueryView>
      </Section>
    </>
  );
}
