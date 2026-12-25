import './public-reading.css';
import { PublicLayout } from '../../layout/layouts';
import { Button } from '../../ui';

type Recovery = { label: string } & ({ to: string; state?: unknown; onClick?: never } | { onClick: () => void; to?: never; state?: never });

/** A missing page has a single destination. Keep the section or the caller's return state. */
export function NotFoundBody({ title = 'Страница не найдена', recovery = { label: 'На главную', to: '/' } }: { title?: string; recovery?: Recovery }) {
  return (
    <section className="tr-route-result trh-notfound">
      <div className="tr-route-card">
        <h1>{title}</h1>
        <Button to={recovery.to} state={recovery.state} onClick={recovery.onClick}>{recovery.label}</Button>
      </div>
    </section>
  );
}

export default function NotFoundPage() {
  return <PublicLayout tight><NotFoundBody /></PublicLayout>;
}
