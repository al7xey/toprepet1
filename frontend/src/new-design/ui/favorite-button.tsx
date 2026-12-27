import { Link } from 'react-router-dom';
import { useSession } from '../api/session';
import type { Tutor } from '../api/types';
import { useFavorites } from '../lib/favorites';
import { Icon } from './icon';
import { useToast } from './overlay';

export function FavoriteButton({ tutor, returnTo }: { tutor: Tutor; returnTo?: string }) {
  const { user } = useSession();
  const favorites = useFavorites();
  const notify = useToast();
  if (!user && returnTo) {
    const label = 'Войти, чтобы добавить в избранное';
    return <Link className="fav-heart" to={'/login?next=' + encodeURIComponent(returnTo)}
      aria-label={label + ': ' + tutor.name} title={label}><Icon name="heart" size={21} /></Link>;
  }
  if (user?.role !== 'student' || !favorites || tutor.id === user.tutorId) return null;
  const saved = !!favorites.list?.some(t => t.id === tutor.id);
  const label = favorites.error ? 'Повторить загрузку избранного' : (saved ? 'Убрать из избранного' : 'Добавить в избранное');
  return <button type="button" className="fav-heart" aria-label={label + ': ' + tutor.name} title={label}
    aria-pressed={favorites.list && !favorites.error ? saved : undefined} disabled={(!favorites.list && !favorites.error) || favorites.busy.has(tutor.id)} aria-busy={favorites.busy.has(tutor.id) || undefined}
    onClick={async () => {
      if (favorites.error) { favorites.reload(); return; }
      try {
        await favorites.set(tutor, !saved);
      } catch { notify('Не удалось изменить избранное. Попробуйте еще раз.', 'bad'); }
    }}><Icon name="heart" size={21} /></button>;
}
