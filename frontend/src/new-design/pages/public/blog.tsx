import './public-reading.css';
import '../../../blog/public-article.css';
import { useState } from 'react';
import { sanitizeHtml } from '../../../blog/sanitize-html.mjs';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { articles, articlePath, categories, categoryById, categoryPath, formatDate, hasPublished, relatedArticles, type Article, type Category } from '../../../blog/data';
import { PublicLayout } from '../../layout/layouts';
import { Button, EmptyState, PageHeader, SearchField, Section } from '../../ui';
import { NotFoundBody } from './notfound';

type BlogView = 'home' | 'rubric' | 'article' | 'not-found';

const readTime = (article: Article) => `${Math.max(1, Math.ceil(article.content_html.replace(/<[^>]*>/g, ' ').trim().split(/\s+/).length / 180))} мин чтения`;

type BlogOrigin = {pathname:string; query:string; limit:number};
function ArticleCard({ article, origin }: { article: Article; origin?:BlogOrigin }) {
  const category = categoryById(article.category_id);
  return (
    <article className="trk-blog-card">
      {article.cover_image_url && (
        <Link to={articlePath(article)} state={origin?{blogOrigin:origin}:undefined} className="trk-blog-media" aria-label={`Читать: ${article.title}`} tabIndex={-1}>
          <img src={article.cover_image_url} alt="" loading="lazy" width="640" height="400" />
        </Link>
      )}
      <div className="trk-blog-body">
        {category && <Link to={categoryPath(category)} className="trk-blog-cat">{category.name}</Link>}
        <h3 className="trk-blog-title"><Link to={articlePath(article)} state={origin?{blogOrigin:origin}:undefined}>{article.title}</Link></h3>
        {article.excerpt?.trim() && article.excerpt.trim() !== article.title.trim() && <p className="trk-blog-excerpt">{article.excerpt}</p>}
        <p className="trk-blog-meta">{article.published_at && <><time dateTime={article.published_at}>{formatDate(article.published_at)}</time> · </>}{readTime(article)}</p>
      </div>
    </article>
  );
}

function ArticleGrid({ items, origin }: { items: Article[]; origin?:BlogOrigin }) {
  return <div className="trk-blog-grid">{items.map((article) => <ArticleCard key={article.id} article={article} origin={origin}/>)}</div>;
}
function ArticleBrowse({items,title}:{items:Article[];title:string}){
  const {pathname,state}=useLocation();const navigate=useNavigate();
  const stored=state?.blogBrowse as BlogOrigin|undefined;
  const [query,setQuery]=useState(stored?.pathname===pathname&&typeof stored.query==='string'?stored.query:'');
  const [limit,setLimit]=useState(stored?.pathname===pathname&&Number.isInteger(stored.limit)?Math.max(12,stored.limit):12);
  const normalize=(text:string)=>text.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const words=normalize(query.trim()).split(/\s+/).filter(Boolean);
  const matched=items.filter(article=>words.every(word=>normalize([article.title,article.excerpt,categoryById(article.category_id)?.name].join(' ')).includes(word)));
  const update=(q:string,n:number)=>{
    setQuery(q);setLimit(n);
    // Preserve the local list in browser history without putting search text in the URL.
    void navigate(pathname,{replace:true,state:{...state,blogBrowse:{pathname,query:q,limit:n}},preventScrollReset:true});
  };
  const origin={pathname,query,limit};
  return <Section title={title} reveal={false}>
    <SearchField label="Поиск статей" placeholder="Название или тема" value={query} onChange={q=>update(q,12)}/>
    <div className="p-reading-results"><output>Показано статей: {Math.min(limit,matched.length)} из {matched.length}</output>{query.trim()&&<Button size="s" variant="line" onClick={()=>update('',12)}>Сбросить поиск</Button>}</div>
    {matched.length?<ArticleGrid items={matched.slice(0,limit)} origin={origin}/>:<EmptyState icon="search" title="Статьи не найдены" text="Попробуйте другие слова или выберите раздел." actions={<Button variant="line" onClick={()=>update('',12)}>Все статьи</Button>}/>}
    {matched.length>limit&&<Button variant="line" onClick={()=>update(query,limit+12)}>Показать еще {Math.min(12,matched.length-limit)}</Button>}
  </Section>;
}

function Crumbs({ category, isArticle = false }: { category?: Category; isArticle?: boolean }) {
  const branch: Category[] = [];
  let current = category;
  while (current && branch.length < 8) { branch.unshift(current); current = categoryById(current.parent_id || ''); }
  return (
    <nav className="trk-blog-crumbs" aria-label="Навигационная цепочка">
      <Link to="/blog/">Блог</Link>
      {branch.map((item) => (
        <span key={item.id}> <span aria-hidden="true">/</span> {!isArticle && item === category ? <span aria-current="page">{item.name}</span> : <Link to={categoryPath(item)}>{item.name}</Link>}</span>
      ))}
    </nav>
  );
}

function Home() {
  const roots = categories.filter((c) => !c.parent_id && hasPublished(c));
  return (
    <>
      <PageHeader title="Блог" lead={articles.length ? "Материалы по школьным предметам" : undefined} />
      {roots.length > 0 && (
        <nav className="trk-blog-rubrics" aria-label="Направления блога">
          {roots.map((c) => <Link key={c.id} to={categoryPath(c)}>{c.name}</Link>)}
        </nav>
      )}
      {articles.length ? (
        <ArticleBrowse key="all" title="Свежее" items={articles}/>
      ) : (
        <section className="trk-blog-empty-card"><div><h2>Статей пока нет</h2><p>Продолжайте подготовку: проверьте знания в тестах или разберите задачу с ИИ-помощником.</p></div><div className="trk-blog-empty-actions"><Button to="/learn">Перейти к разборам</Button><Button to="/assistant" variant="line">Спросить ИИ</Button></div></section>
      )}
    </>
  );
}

function Rubric() {
  const slugPath = (useParams()['*'] || '').replace(/\/+$/, '');
  const category = categories.find((c) => categoryPath(c) === `/blog/rubrics/${slugPath}/`);
  if (!category || !hasPublished(category)) return <NotFoundBody title="Рубрика не найдена" recovery={{ to: '/blog/', label: 'В блог' }} />;
  const ids = new Set([category.id]);
  for (let i = 0; i < 8; i++) categories.filter((c) => c.parent_id && ids.has(c.parent_id)).forEach((c) => ids.add(c.id));
  const selected = articles.filter((a) => ids.has(a.category_id));
  const children = categories.filter((c) => c.parent_id === category.id && hasPublished(c));
  return (
    <>
      <PageHeader title={category.name} lead={category.description || undefined} />
      <Crumbs category={category} />
      {children.length > 0 && (
        <nav className="trk-blog-rubrics" aria-label="Разделы рубрики">
          {children.map((c) => <Link key={c.id} to={categoryPath(c)}>{c.name}</Link>)}
        </nav>
      )}
      <ArticleBrowse key={category.id} title="Статьи" items={selected}/>
    </>
  );
}

function ArticleMarkup({ article }: { article: Article }) {
  const url = `https://toprepet.ru${articlePath(article)}`;
  const category = categoryById(article.category_id);
  const schema = {
    '@context': 'https://schema.org', '@type': 'BlogPosting', '@id': `${url}#article-content`,
    url, headline: article.title, description: article.excerpt,
    text: article.content_html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    author: { '@type': 'Person', name: article.author_name },
    publisher: { '@type': 'Organization', name: 'TopRepet', url: 'https://toprepet.ru/' },
    articleSection: category?.name, datePublished: article.published_at || undefined,
    dateModified: article.modified_at || article.updated_at,
    image: article.cover_image_url || undefined, inLanguage: 'ru-RU',
  };
  return <script type="application/ld+json">{JSON.stringify(schema).replace(/</g, '\\u003c')}</script>;
}

function ArticleView() {
  const {state}=useLocation();
  const origin=state?.blogOrigin as BlogOrigin|undefined;
  const fromList=origin&&/^\/blog\/(?:rubrics\/[a-z0-9/-]+\/)?$/.test(origin.pathname)&&typeof origin.query==='string'&&Number.isInteger(origin.limit)?origin:null;
  const { slug } = useParams();
  const article = articles.find((a) => a.slug === slug);
  if (!article) return <NotFoundBody title="Статья не найдена" recovery={{ to: '/blog/', label: 'В блог' }} />;
  const category = categoryById(article.category_id);
  const related = relatedArticles(article);
  return (
    <>
      <article id="article-content" className="trk-blog-article">
        <PageHeader title={article.title} lead={article.excerpt?.trim() !== article.title.trim() ? article.excerpt : undefined} back={fromList?{to:fromList.pathname,label:'К статьям',state:{blogBrowse:fromList}}:undefined}/>
        <Crumbs category={category} isArticle />
        <ArticleMarkup article={article} />
        <p className="trk-blog-meta">
          <strong>{article.author_name}</strong>
          {article.published_at && <> · <time dateTime={article.published_at}>{formatDate(article.published_at)}</time></>}
          {' · '}{readTime(article)}
        </p>
        {article.cover_image_url && <figure className="trk-blog-cover"><img src={article.cover_image_url} alt={article.cover_image_alt || ''} width="1200" height="675" /></figure>}
        <section aria-label="Текст статьи" className="trk-blog-body-text" dangerouslySetInnerHTML={{ __html: sanitizeHtml(article.content_html, { articleBody: true }) }} />
      </article>
      <aside className="trk-blog-cta">
        <h2 className="trk-cardtitle">Нужна помощь с этой темой?</h2>
        <p>Сравните анкеты и напишите преподавателю, если хотите уточнить детали.</p>
        <Button to="/teachers" size="lg">Найти репетитора</Button>
      </aside>
      {related.length > 0 && <Section title="Читайте также"><ArticleGrid items={related} /></Section>}
    </>
  );
}

/** Публичный блог: главная, рубрики, статьи. Данные берутся из snapshot.json (его обновляет sync-blog). */
export default function BlogPage({ page }: { page: BlogView }) {
  return (
    <PublicLayout tight>
      {page === 'home' ? <Home /> : page === 'rubric' ? <Rubric /> : page === 'article' ? <ArticleView /> : <NotFoundBody />}
    </PublicLayout>
  );
}
