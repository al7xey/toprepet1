import './public-reading.css';
import type { ReactNode } from 'react';
import { PublicLayout } from '../../layout/layouts';
import { Button, PageHeader } from '../../ui';

export function NotFoundBody({ title = 'Страница не найдена', text = 'Возможно, ссылка устарела или страница переехала.', action }: { title?: string; text?: string; action?: ReactNode }) {
  return (
    <section className="trh-sec trh-notfound">
      <PageHeader title={title} lead={text} />
      <div className="trk-actions">{action ?? <><Button to="/" size="lg">На главную</Button><Button to="/teachers" variant="line" size="lg">Найти репетитора</Button></>}</div>
    </section>
  );
}

export default function NotFoundPage() {
  return <PublicLayout tight><NotFoundBody /></PublicLayout>;
}
