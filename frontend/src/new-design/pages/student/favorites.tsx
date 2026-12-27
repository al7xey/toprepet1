import { useFavorites } from '../../lib/favorites';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, ErrorState, LoadingList, PageHeader, TutorGrid } from '../../ui';

export default function FavoritesPage() {
  const favorites = useFavorites();
  return <AppLayout role="student">
    <PageHeader title="Избранное" />
    {favorites?.error ? <ErrorState text={favorites.error} onRetry={favorites.reload} /> :
      !favorites?.list ? <LoadingList rows={2} /> :
      favorites.list.length ? <TutorGrid tutors={favorites.list} /> :
      <EmptyState icon="heart" title="Пока никого не сохранили" text="Нажмите на сердце рядом с репетитором, чтобы вернуться к его анкете."
        actions={<Button to="/teachers">Найти репетитора</Button>} />}
  </AppLayout>;
}
