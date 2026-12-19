import './public-reading.css';
import { useLayoutEffect } from 'react';
import { Link, useHref, useLocation, useParams } from 'react-router-dom';
import { PublicLayout } from '../../layout/layouts';
import { Button, Icon, PageHeader } from '../../ui';
import { LEGAL_DOCUMENTS } from './legal-docs';
import { NotFoundBody } from './notfound';

/** Документы: список и страница документа с оглавлением. Адреса прежние: /legal/ и /legal/:document/. */
export default function LegalPage() {
  const { document: slug } = useParams();
  const { hash } = useLocation();
  const doc = slug ? LEGAL_DOCUMENTS.find((d) => d.slug === slug) : undefined;
  // При <base href> ссылка «#id» ведёт на главную, поэтому оглавление ссылается на полный адрес документа.
  const docHref = useHref(`/legal/${slug ?? ''}/`);
  useLayoutEffect(() => {
    const section = doc?.sections.find(({ id }) => hash === `#${id}`);
    if (!section) return;
    // The global scroll reset runs during the route commit, after native fragment
    // navigation may have tried to scroll. Wait for this lazy document to be laid out.
    const frame = requestAnimationFrame(() => {
      document.getElementById(section.id)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [doc, hash]);
  if (slug && !doc) return <PublicLayout tight><NotFoundBody title="Документ не найден" action={<Button to="/legal/">Все документы</Button>} /></PublicLayout>;
  if (!doc) {
    return (
      <PublicLayout tight>
        <PageHeader title="Документы" lead="Правила работы сервиса, условия для репетиторов и информация об оплате." />
        <nav className="trk-legal-list" aria-label="Документы">
          {LEGAL_DOCUMENTS.map((d) => (
            <Link key={d.slug} to={`/legal/${d.slug}/`}><strong>{d.title}</strong><span>{d.description}</span><Icon name="right" /></Link>
          ))}
        </nav>
      </PublicLayout>
    );
  }
  return (
    <PublicLayout tight>
      <PageHeader title={doc.title} lead={doc.description} back={{ to: '/legal/', label: 'Все документы' }} />
      <div className="trk-legal">
        <nav className="trk-legal-toc" aria-label="Содержание документа">
          <strong>В этом документе</strong>
          <ol>{doc.sections.map((s) => <li key={s.id}><a href={`${docHref}#${s.id}`} aria-current={hash === `#${s.id}` ? "location" : undefined}>{s.title}</a></li>)}</ol>
        </nav>
        {doc.sections.map((s) => <section key={s.id} id={s.id}><h2 className="h3">{s.title}</h2>{s.content}</section>)}
      </div>
    </PublicLayout>
  );
}
