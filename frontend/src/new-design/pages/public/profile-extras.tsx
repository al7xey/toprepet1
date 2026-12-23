import { useRef, useState, type Ref } from 'react';
import { api, type Tutor } from '../../api';
import { useQuery } from '../../api/hooks';
import { plural } from '../../lib/format';
import { Button, Icon, QueryView, Section } from '../../ui';

/** Бесплатные тематические материалы репетитора. Раздела нет, пока нет ни одного материала. */
export function MaterialsSection({ tutorId }: { tutorId: string }) {
  const materials = useQuery(`materials-${tutorId}`, () => api.listTutorMaterials(tutorId));
  const section = useRef<HTMLElement>(null);
  const [retried, setRetried] = useState(false);
  if (!materials.data?.length && !materials.error && !retried) return null;
  const retry = () => {
    section.current?.focus({ preventScroll: true });
    setRetried(true);
    materials.reload();
  };
  return (
    <>
      <hr className="rule" />
      <Section title="Бесплатные материалы" ref={section} tabIndex={-1}>
        {materials.error && <div className="pf-material-recovery" role="alert">
          <span>Не удалось загрузить материалы.</span>
          <Button variant="line" size="s" onClick={retry}>Повторить</Button>
        </div>}
        {retried && !materials.error && !materials.data?.length && <output className="sm muted">{materials.loading ? 'Загружаем материалы…' : 'Пока нет материалов'}</output>}
        <div className="pf-materials">
          {materials.data?.map((m) => (
            <details key={m.id} className="pf-material">
              <summary>
                <span className="pf-material-label"><b>{m.title}</b>{m.subject && <span className="muted">{m.subject}</span>}</span>
                <Icon name="down" />
              </summary>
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
  const includesArchived = reviews.data?.some(r=>r.voteStatus==='archived'||r.voteStatus==='unknown');
  const rating = tutor.reviewsCount && tutor.rating != null
    ? tutor.rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : null;
  return (
    <>
      <hr className="rule" />
      <Section title="Отзывы" id="profile-reviews" className="trh-pf-reviews" ref={sectionRef} tabIndex={-1}>
        {rating && <p className="pf-review-summary"><b>{rating} из 5</b><span>{tutor.reviewsCount} {(includesArchived ? plural(tutor.reviewsCount, 'голос', 'голоса', 'голосов') : plural(tutor.reviewsCount, 'отзыв', 'отзыва', 'отзывов'))}</span></p>}
        <QueryView query={reviews} empty={(items) => items.some((item) => item.status === 'published') ? null : <p className="pf-review-empty muted">Пока нет отзывов</p>}>
          {(items) => <ul className="pf-reviews">{items.filter((item) => item.status === 'published').map((item) => (
            <li key={item.id}>
              <article className="pf-review-entry">
                <header className="pf-review-meta"><b>{item.authorName || 'Ученик'}</b><span><Icon name="star-on" />{item.rating} из 5</span></header>
                {item.source==='conversation'&&<small>Общались на TopRepet</small>}
                {item.voteStatus==='archived'&&<small>Предыдущий отзыв автора · без повторного голоса</small>}
                {item.voteStatus==='unknown'&&<small>Архивный отзыв · авторство не подтверждено</small>}
                <p>{item.text}</p>
                {item.reply && <div className="pf-review-reply"><b>Ответ репетитора</b><p>{item.reply}</p></div>}
              </article>
            </li>
          ))}</ul>}
        </QueryView>
      </Section>
    </>
  );
}
