import './public-reading.css';
import './legal-reading.css';
import { useLayoutEffect } from 'react';
import { Link, useHref, useLocation, useParams } from 'react-router-dom';
import { PublicLayout } from '../../layout/layouts';
import { Icon, PageHeader } from '../../ui';
import { LEGAL_DOCUMENTS } from './legal-docs';
import { NotFoundBody } from './notfound';

/** Документы: список и страница документа с оглавлением. Адреса прежние: /legal/ и /legal/:document/. */
export default function LegalPage() {
  const { document: slug } = useParams();
  const { hash } = useLocation();
  const doc = slug ? LEGAL_DOCUMENTS.find((d) => d.slug === slug) : undefined;
  const docHref = useHref(`/legal/${slug ?? ''}/`);
  function reveal(id: string, focus: boolean) {
    const current = document.getElementById(id);
    if (!current) return;
    if (focus) current.querySelector('h2')?.focus({ preventScroll: true });
    const header = document.querySelector('.trh-public-nav');
    if (!header) { current.scrollIntoView({ block: 'start', behavior: 'instant' }); return; }
    // The live glass header can be taller than its nominal desktop token.
    const inset = Math.max(0, header.getBoundingClientRect().bottom) + 16;
    window.scrollBy({ top: current.getBoundingClientRect().top - inset, behavior: 'instant' });
  }
  useLayoutEffect(() => {
    const section = doc?.sections.find(({ id }) => hash === `#${id}`);
    if (!section) return;
    // The global scroll reset runs during the route commit, after native fragment
    // navigation may have tried to scroll. Wait for this lazy document to be laid out.
    const frame = requestAnimationFrame(() => {
      reveal(section.id, true);
    });
    return () => cancelAnimationFrame(frame);
  }, [doc, hash]);
  if (slug && !doc) return <PublicLayout tight><NotFoundBody title="Документ не найден" recovery={{ to: '/legal/', label: 'Все документы' }} /></PublicLayout>;
  if (!doc) {
    return (
      <PublicLayout tight>
        <PageHeader title="Документы" />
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
          <ol>{doc.sections.map((s) => <li key={s.id}><a href={`${docHref}#${s.id}`} aria-current={hash === `#${s.id}` ? 'location' : undefined} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            // The prerender uses a document-wide <base>. Keep a real full
            // href for modifier clicks, but change only the actual document
            // fragment for regular activation (including a slashless URL).
            event.preventDefault();
            if (window.location.hash === `#${s.id}`) reveal(s.id, true);
            else window.location.hash = s.id;

          }}>{s.title}</a></li>)}</ol>
        </nav>
        <article className="p-legal-text" aria-label={doc.title}>
          {doc.sections.map((s) => <section key={s.id} id={s.id} data-public-anchor=""><h2 className="h3" tabIndex={-1}>{s.title}</h2>{s.content}</section>)}
        </article>
      </div>
    </PublicLayout>
  );
}
