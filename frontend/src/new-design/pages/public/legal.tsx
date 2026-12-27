import './public-reading.css';
import './legal-reading.css';
import { useLayoutEffect, useState } from 'react';
import { Link, useHref, useLocation, useNavigate, useParams } from 'react-router-dom';
import { PublicLayout } from '../../layout/layouts';
import { Button, EmptyState, Icon, PageHeader, SearchField } from '../../ui';
import { LEGAL_DOCUMENTS } from './legal-docs';
import { NotFoundBody } from './notfound';

/** Документы: список и страница документа с оглавлением. Адреса прежние: /legal/ и /legal/:document/. */
export default function LegalPage() {
  const { document: slug } = useParams();
  const { hash, state, pathname } = useLocation();
  const navigate=useNavigate();
  const [query, setQuery] = useState<string>(() => typeof state?.legalTopic === 'string' ? state.legalTopic : '');
  function updateQuery(value:string){
    setQuery(value);
    // Keep the search on this history entry so browser Back restores the list.
    void navigate({pathname,hash},{replace:true,state:{...state,legalTopic:value},preventScrollReset:true});
  }
  const normalize=(value:string)=>value.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const terms=normalize(query.trim()).split(/\s+/).filter(Boolean);
  const includesAll=(text:string)=>terms.every(word=>normalize(text).includes(word));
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
    // Match published document/section labels only. Private search text stays out of URLs.
    const choices = LEGAL_DOCUMENTS.flatMap(d => {
      const match = includesAll(d.title + ' ' + d.description);
      const sections = terms.length ? d.sections.filter(part => includesAll(part.title)||includesAll(d.title+' '+part.title)) : [];
      return match || sections.length ? [{d, sections}] : [];
    });
    return (
      <PublicLayout tight>
        <PageHeader title="Документы" lead="Правила сервиса, оплата и защита данных." />
        <SearchField label="Поиск по документам и разделам" placeholder="Например, возврат" value={query} onChange={updateQuery}/>
        {terms.length>0&&<div className="p-reading-results"><output>Документов: {choices.length} · Разделов: {choices.reduce((count,entry)=>count+entry.sections.length,0)}</output></div>}
        {choices.length ? <nav className="trk-legal-list" aria-label="Документы">
          {choices.map(({d,sections}) => (
            <div className="legal-index-group" key={d.slug}>
              <Link to={`/legal/${d.slug}/`} state={{legalTopic:query}}><strong>{d.title}</strong><span>{d.description}</span><Icon name="right" /></Link>
              {sections.map(part=><Link className="legal-section-match" key={part.id} to={`/legal/${d.slug}/#${part.id}`} state={{legalTopic:query}}>{part.title}<Icon name="right"/></Link>)}
            </div>
          ))}
        </nav> : <EmptyState icon="search" title="Раздел не найден" text="Попробуйте короткое слово: оплата, возврат, данные." actions={<Button variant="line" onClick={()=>updateQuery('')}>Все документы</Button>}/>}
      </PublicLayout>
    );
  }
  return (
    <PublicLayout tight>
      <PageHeader title={doc.title} lead={doc.description} back={{ to: '/legal/', label: 'Все документы', state:{legalTopic:state?.legalTopic} }} />
      <div className="trk-legal">
        <nav className="trk-legal-toc" id="legal-contents" aria-label="Содержание документа">
          <strong>В этом документе</strong>
          <ol>{doc.sections.map((s) => <li key={s.id}><a href={`${docHref}#${s.id}`} aria-current={hash === `#${s.id}` ? 'location' : undefined} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            // The prerender uses a document-wide <base>. Keep a real full
            // href for modifier clicks, but change only the actual document
            // fragment for regular activation (including a slashless URL).
            event.preventDefault();
            if (window.location.hash === `#${s.id}`) reveal(s.id, true);
            else void navigate({pathname,hash:'#'+s.id},{state,preventScrollReset:true});

          }}>{s.title}</a></li>)}</ol>
        </nav>
        <article className="p-legal-text" aria-label={doc.title}>
          {doc.sections.map((s) => <section key={s.id} id={s.id} data-public-anchor=""><h2 className="h3" tabIndex={-1}>{s.title}</h2>{s.content}</section>)}
          <button type="button" className="p-legal-return" onClick={()=>{
            const toc = document.getElementById('legal-contents');
            if(toc){
              if(hash)void navigate({pathname,hash:''},{replace:true,state,preventScrollReset:true});
              requestAnimationFrame(()=>{toc.scrollIntoView({block:'start',behavior:'instant'});toc.querySelector('a')?.focus({preventScroll:true});});
            }
          }}><Icon name="arrow-up"/>К содержанию</button>
        </article>
      </div>
    </PublicLayout>
  );
}
