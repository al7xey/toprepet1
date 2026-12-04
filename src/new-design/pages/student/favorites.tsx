import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, PageHeader, QueryView, TutorGrid } from '../../ui';

export default function FavoritesPage() {
  const favorites = useQuery('favorites', () => api.listFavorites());
  return (
    <AppLayout role="student">
      <PageHeader title="Избранные репетиторы" back={{ to: '/me/tutors', label: 'Мои репетиторы' }} />
      <QueryView query={favorites} empty={(items) => (items.length ? null : <EmptyState icon="star" title="Избранных пока нет" text="Нажмите «В избранное» в анкете, и репетитор появится здесь." actions={<Button to="/teachers">Найти репетитора</Button>} />)}>
        {(items) => <TutorGrid tutors={items} />}
      </QueryView>
    </AppLayout>
  );
}
