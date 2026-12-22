import './tutor-showcase.css';
import { Link } from 'react-router-dom';
import { Icon } from './icon';
import type { Query } from '../api/hooks';
import type { Tutor } from '../api/types';
import { TutorGrid } from './domain';
import { Button, EmptyState, ErrorState } from './kit';

export function CatalogArrow({ onClick }: { onClick?: () => void }) {
  return <Link className="sky-show-next" to="/teachers" aria-label="Все анкеты" onClick={onClick}><Icon name="arrow" /></Link>;
}

/** Landing pages must not present build-time sample cards as a successful API response. */
export function TutorShowcase({ query }: { query: Query<Tutor[]> }) {
  if (query.error) return <ErrorState text={query.error} onRetry={query.reload} />;
  if (!query.data) return (
    <section aria-label="Загрузка" aria-busy="true">
      <TutorGrid tutors={[]} layout="row">
        {Array.from({ length: 4 }, (_, index) => <span key={index} className="skel tutor-card-skeleton" aria-hidden="true" />)}
      </TutorGrid>
    </section>
  );
  if (!query.data.length) return <EmptyState icon="search" title="Анкеты скоро появятся" text="Пока нет опубликованных анкет. Загляните позже или откройте раздел помощи." actions={<Button to="/help" variant="line">Помощь</Button>} />;
  return <TutorGrid tutors={query.data} layout="row" />;
}
