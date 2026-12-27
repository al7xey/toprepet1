import './public-reading.css';
import './public-recovery.css';
import { PublicLayout } from '../../layout/layouts';
import { Button, Icon } from '../../ui';

type Recovery = { label: string } & ({ to: string; state?: unknown; onClick?: never } | { onClick: () => void; to?: never; state?: never });

/** A missing page has a single destination. Keep the section or the caller's return state. */
export function NotFoundBody({ title = 'Страница не найдена', detail, recovery = { label: 'На главную', to: '/' } }: { title?: string; detail?: string; recovery?: Recovery }) {
  return (
    <section className="tr-route-result trh-notfound">
      <div className="tr-route-card">
        <span className="trh-recovery-icon" aria-hidden="true"><Icon name="search" size={24}/></span>
        <h1>{title}</h1>
        <p>{detail ?? (title === 'Анкета не найдена' ? 'Возможно, преподаватель обновил или удалил анкету.' : title === 'Анкета недоступна' ? 'Эта анкета сейчас скрыта. Можно продолжить поиск в каталоге.' : 'Проверьте адрес или вернитесь к разделу, из которого пришли.')}</p>
        <Button to={recovery.to} state={recovery.state} onClick={recovery.onClick}>{recovery.label}</Button>
      </div>
    </section>
  );
}

export default function NotFoundPage() {
  return <PublicLayout tight><NotFoundBody /></PublicLayout>;
}
