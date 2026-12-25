import { useLayoutEffect, useRef, useState, type Ref } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isReviewAnchor, reviewAnchor } from '../../lib/review-anchor';
import { revealReviewAnchor } from '../../lib/review-scroll';
import { api, type Tutor } from '../../api';
import { useQuery } from '../../api/hooks';
import { plural } from '../../lib/format';
import { Button, Icon, QueryView, Section } from '../../ui';

/** Бесплатные тематические материалы репетитора. Раздела нет, пока нет ни одного материала. */
export function MaterialsSection({ tutorId }: { tutorId: string }) {
  const materials = useQuery(`materials-${tutorId}`, () => api.listTutorMaterials(tutorId));
  const section = useRef<HTMLElement>(null);
  const [retried, setRetried] = useState(false);
  if (!materials.data?.length && !materials.error && !retried) return materials.loading ? <span hidden data-review-layout-pending="" /> : null;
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
  const location = useLocation();
  const navigate = useNavigate();
  useLayoutEffect(() => {
    if (!isReviewAnchor(location.hash) || reviews.loading) return;
    if (reviews.error) {
      // Keep the intended anchor for Retry, but reveal the ordinary public error.
      const retry = document.getElementById('profile-reviews')?.querySelector<HTMLButtonElement>('.trk-empty-actions button');
      return retry ? revealReviewAnchor(retry) : undefined;
    }
    if (!reviews.data) return;
    const target = location.hash.slice(1);
    const exists = reviews.data.some(item => item.status === 'published' &&
      (reviewAnchor(item.id) === target || (item.reply && reviewAnchor(item.id, true) === target)));
    if (!exists) {
      // A stale notification must not request the hidden/private review itself.
      // Keep the same history entry and origin, and open the available section.
      void navigate({ pathname: location.pathname, search: location.search, hash: '#profile-reviews' },
        { replace: true, state: location.state, preventScrollReset: true });
    }
  }, [location, navigate, reviews.data, reviews.error, reviews.loading]);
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
              <article className="pf-review-entry" id={reviewAnchor(item.id)} data-review-anchor="">
                <header className="pf-review-meta"><b>{item.authorName || 'Ученик'}</b><span><Icon name="star-on" />{item.rating} из 5</span></header>
                {item.source==='conversation'&&<small>Общались на TopRepet</small>}
                {item.voteStatus==='archived'&&<small>Предыдущий отзыв автора · без повторного голоса</small>}
                {item.voteStatus==='unknown'&&<small>Архивный отзыв · авторство не подтверждено</small>}
                <p>{item.text}</p>
                {item.reply && <div className="pf-review-reply" id={reviewAnchor(item.id, true)} data-review-anchor=""><b>Ответ репетитора</b><p>{item.reply}</p></div>}
              </article>
            </li>
          ))}</ul>}
        </QueryView>
      </Section>
    </>
  );
}
