import { useCredentialFormReady } from '../shared/lib/use-credential-form'
import { lazy, Suspense, useEffect, useRef, useState, type SyntheticEvent, type MouseEvent } from 'react'
import './blog.css'
import './blog-adapter.css'
import { Link, NavLink, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { transliterate } from 'transliteration'
import { Icon } from '../new-design/ui/icon'
import { blogDb } from './client'
import { articlePlainText, renderContent, suggestedExcerpt } from './content'
import { compressImage } from './compress-image'
import { articlePath, formatDate, type Article, type Category } from './data'

const RichEditor = lazy(() => import('./rich-editor').then(module => ({ default: module.RichEditor })))
const emptyDoc: Record<string, unknown> = { type: 'doc', content: [{ type: 'paragraph' }] }
const slugify = (value: string) => transliterate(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const message = (error: unknown) => error instanceof Error ? error.message : 'Не удалось выполнить действие'

function categoryTrail(items: Category[], item: Category) {
  const labels = [item.name], seen = new Set([item.id])
  let parent = item.parent_id
  while (parent && !seen.has(parent)) {
    const next = items.find(row => row.id === parent)
    if (!next) break
    labels.unshift(next.name); seen.add(next.id); parent = next.parent_id
  }
  return labels.join(' / ')
}

// Carry only the list filters, not an arbitrary return URL.
function articleListHref(search: unknown) {
  const result = new URLSearchParams()
  if (typeof search === 'string') {
    const raw = new URLSearchParams(search)
    const q = raw.get('q')?.trim(), status = raw.get('status')
    if (q) result.set('q', q)
    if (status === 'published' || status === 'draft') result.set('status', status)
    const category=raw.get('category'),shown=Number(raw.get('shown'))
    if(category)result.set('category',category)
    if(Number.isInteger(shown)&&shown>24&&shown<=1000)result.set('shown',String(shown))
  }
  return '/blog/admin/articles/' + (result.size ? '?' + result : '')
}

function AdminNav({onExit}:{onExit:()=>void}) {
  return <header className="blog-admin-header"><div className="blog-container">
    <Link to="/blog/admin/">TopRepet · Админка</Link>
    <nav aria-label="Управление блогом">
      <NavLink end to="/blog/admin/">Обзор</NavLink>
      <NavLink to="/blog/admin/articles">Статьи</NavLink>
      <NavLink to="/blog/admin/categories">Рубрики</NavLink>
      <Link to="/blog/">Блог</Link>
    </nav>
    <button className="blog-admin-exit" type="button" onClick={onExit}>Выйти</button>
  </div></header>;
}
function Login() { const navigate = useNavigate(); const [email,setEmail] = useState(''); const [password,setPassword] = useState(''); const [error,setError] = useState(''); const [busy,setBusy] = useState(false); const ready = useCredentialFormReady(); async function submit(event: SyntheticEvent) { event.preventDefault(); if (!ready) return; setBusy(true); setError(''); const { error: signError } = await blogDb.auth.signInWithPassword({ email, password }); if (signError) { setError('Не удалось войти. Проверьте логин и пароль.'); setBusy(false); return } const { data, error: adminError } = await blogDb.rpc('is_blog_admin'); if (adminError || !data) { await blogDb.auth.signOut(); setError('Для этого аккаунта нет доступа к админке.'); setBusy(false); return } void navigate('/blog/admin/') } return <div className="blog-root blog-admin ym-hide-content ym-disable-keys"><main className="blog-login"><Link to="/blog/"><Icon name="back" size={18} /> Блог</Link><h1>Вход в админку</h1><form method="post" onSubmit={submit}><label>Электронная почта<input type="email" name="email" required readOnly={!ready} autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} /></label><label>Пароль<input type="password" name="password" required readOnly={!ready} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} /></label>{error && <p role="alert" className="blog-error">{error}</p>}<button className="blog-button" type="submit" disabled={!ready || busy}>Войти</button></form></main></div> }
function Dashboard() {
  const [rows, setRows] = useState<Article[] | null>(null);
  const [error,setError] = useState('');
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const { data, error: resultError } = await blogDb.from('articles')
          .select('id,title,slug,status,published_at,updated_at').order('updated_at', { ascending:false }).limit(100);
        if (!current) return;
        if (resultError) setError(resultError.message);
        else setRows((data || []) as Article[]);
      } catch (cause) {
        if (current) setError(message(cause));
      }
    })();
    return () => { current = false; };
  },[attempt]);
  return <main className="blog-container blog-admin-main">
    <div className="blog-admin-title"><h1>Обзор</h1><Link className="blog-button" to="/blog/admin/articles/new/">Новая статья</Link></div>
    {error ? <div className="blog-dashboard-state">
      <p className="blog-error" role="alert">Не удалось загрузить данные: {error}</p>
      <button type="button" className="blog-button" onClick={() => { setError(''); setAttempt(n => n + 1); }}>Попробовать снова</button>
    </div> : rows === null ? <output className="blog-dashboard-state">Загружаем статьи…</output> : <>
      {rows.length === 100 && <p className="blog-dashboard-state">Показатели по последним 100 статьям</p>}
      <div className="blog-stats">
        <Link to="/blog/admin/articles/">Всего статей<strong>{rows.length}</strong><Icon name="right" size={16}/></Link>
        <Link to="/blog/admin/articles/?status=published">Опубликовано<strong>{rows.filter(x => x.status === 'published').length}</strong><Icon name="right" size={16}/></Link>
        <Link to="/blog/admin/articles/?status=draft">Черновики<strong>{rows.filter(x => x.status === 'draft').length}</strong><Icon name="right" size={16}/></Link>
      </div>
      <h2>Последние статьи</h2>
      {rows.length ? <div className="blog-admin-list">{rows.slice(0,5).map(item =>
        <Link key={item.id} to={`/blog/admin/articles/edit/?id=${item.id}`}>{item.title}
          <small><span className="blog-list-status" data-published={item.status === 'published'}>{item.status === 'published' ? 'Опубликована' : 'Черновик'}</span><time dateTime={item.updated_at}>{formatDate(item.updated_at)}</time></small>
        </Link>)}</div> : <p className="blog-empty-recent">Статей пока нет.</p>}
    </>}
  </main>;
}
function ArticleList() {
  const [params, setParams] = useSearchParams();
  const listState = { listSearch: params.toString() };
  const search = params.get('q') || '';
  const tab = params.get('status');
  const status = tab === 'draft' || tab === 'published' ? tab : '';
  const category=params.get('category')||'';
  const shown=Number(params.get('shown'));const limit=Number.isInteger(shown)&&shown>24&&shown<=1000?shown:24;
  function filter(key: 'q'|'status'|'category', value: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key,value); else next.delete(key);
      next.delete('shown');
      return next;
    }, {replace:true,preventScrollReset:true});
  }

  const [items,setItems] = useState<Article[] | null>(null);
  const [rubrics,setRubrics]=useState<Category[]|null>(null);
  const [rubricError,setRubricError]=useState(false);
  const [rubricAttempt,setRubricAttempt]=useState(0);
  useEffect(()=>{
    let current=true;
    void (async()=>{
      try{const response=await blogDb.from('categories').select('id,name,slug,parent_id,description,sort_order').order('sort_order');
        if(response.error)throw response.error;if(current){setRubrics((response.data||[]) as Category[]);setRubricError(false);}}
      catch{if(current)setRubricError(true);}
    })();
    return()=>{current=false;};
  },[rubricAttempt]);
  const [error,setError] = useState('');
  const [attempt,setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const { data,error } = await blogDb.from('articles').select('id,title,slug,status,published_at,updated_at,category_id').order('updated_at',{ascending:false});
        if (!current) return;
        if (error) setError(error.message);
        else setItems((data || []) as Article[]);
      } catch (cause) {
        if (current) setError(message(cause));
      }
    })();
    return () => { current = false; };
  },[attempt]);
  useEffect(() => {
    if (attempt && items !== null && document.activeElement === document.body) heading.current?.focus();
  },[attempt,items]);
  const normalize=(text:string)=>text.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const words=normalize(search.trim()).split(/\s+/).filter(Boolean);
  const visible = items?.filter(item => (!status || item.status === status) && (!category || item.category_id===category) &&
    words.every(word=>normalize(item.title+' '+item.slug).includes(word))) || [];
  const revealMore=()=>setParams(previous=>{const next=new URLSearchParams(previous);next.set('shown',String(Math.min(1000,limit+24)));return next;},{replace:true,preventScrollReset:true});

  return <main className="blog-container blog-admin-main">
    <div className="blog-admin-title"><h1 ref={heading} tabIndex={-1}>Статьи</h1><Link className="blog-button" to="/blog/admin/articles/new/" state={listState}>Новая статья</Link></div>
    {error ? <div className="blog-dashboard-state">
      <p className="blog-error" role="alert">Не удалось загрузить данные: {error}</p>
      <button type="button" className="blog-button" onClick={() => { setError(''); setAttempt(n => n + 1); }}>Повторить загрузку</button>
    </div> : items === null ? <output>Загружаем статьи…</output> : items.length ? <>
      <div className="blog-list-filters">
        <label>Найти статью<input type="search" value={search} onChange={event=>filter('q',event.target.value)} placeholder="Название или адрес" /></label>
        <label>Статус статьи<select value={status} onChange={event=>filter('status',event.target.value)}><option value="">Все статьи</option><option value="draft">Черновики</option><option value="published">Опубликованные</option></select></label>
      </div>
      {(rubrics||rubricError)&&<div className="blog-category-filter">{rubrics&&<label>Рубрика статьи<select value={category} onChange={event=>filter('category',event.target.value)}><option value="">Все рубрики</option>{category&&!rubrics.some(item=>item.id===category)&&<option value={category}>Рубрика недоступна</option>}{rubrics.map(item=><option key={item.id} value={item.id}>{categoryTrail(rubrics,item)}</option>)}</select></label>}{rubricError&&<div><span>Не удалось загрузить рубрики.</span><button type="button" onClick={()=>setRubricAttempt(n=>n+1)}>Повторить рубрики</button></div>}</div>}
      {visible.length>0&&<div className="blog-filter-summary"><output>{search||status||category?`Найдено: ${visible.length} из ${items.length}`:`Статей: ${items.length}`}{visible.length>limit?` · Показано: ${limit}`:''}</output>{(search||status||category)&&<button type="button" onClick={()=>setParams({}, {replace:true,preventScrollReset:true})}>Сбросить фильтры</button>}</div>}
      {visible.length ? <div className="blog-admin-list">{visible.slice(0,limit).map(item =>
      <Link to={`/blog/admin/articles/edit/?id=${item.id}`} state={listState} key={item.id} className="blog-edit-entry"><strong>{item.title}</strong><Icon name="right" className="blog-edit-arrow"/><small><span className="blog-list-status" data-published={item.status === 'published'}>{item.status === 'published' ? 'Опубликована' : 'Черновик'}</span><time dateTime={item.updated_at}>{formatDate(item.updated_at)}</time>{rubrics&&rubrics.find(c=>c.id===item.category_id)&&<span className="blog-list-category">{categoryTrail(rubrics,rubrics.find(c=>c.id===item.category_id)!)}</span>}</small></Link>)}</div> : <div className="blog-dashboard-state"><output>Статьи не найдены</output><button className="blog-button" onClick={()=>setParams({}, {replace:true,preventScrollReset:true})}>Сбросить фильтры</button></div>}{visible.length>limit&&<button type="button" className="blog-show-more" onClick={revealMore}>Показать еще {Math.min(24,visible.length-limit)}</button>}</> : <p>Статей пока нет.</p>}
  </main>;
}
function Categories() {
  const [items,setItems] = useState<Category[] | null>(null);
  const [name,setName] = useState('');
  const [parent,setParent] = useState('');
  const [loadError,setLoadError] = useState('');
  const [saveError,setSaveError] = useState('');
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);

  async function fetchCategories() {
    const {data,error} = await blogDb.from('categories').select('id,name,slug,parent_id,description,sort_order').order('sort_order');
    if (error) throw error;
    return (data || []) as Category[];
  }
  async function load() {
    setItems(null);
    setLoadError('');
    try {
      setItems(await fetchCategories());
    } catch (error) {
      setLoadError('Не удалось загрузить рубрики: ' + message(error));
    }
  }
  useEffect(() => {
    let current = true;
    void fetchCategories().then(
      result => { if (current) setItems(result); },
      error => { if (current) setLoadError('Не удалось загрузить рубрики: ' + message(error)); },
    );
    return () => { current = false; };
  },[]);
  const valid = Boolean(name.trim() && slugify(name.trim()));
  const address = slugify(name.trim());
  const duplicate = Boolean(address && items?.some(item => (item.parent_id || '') === parent && item.slug === address));
  const canCreate = items !== null && valid && !duplicate && !busy;
  const [query, setQuery] = useState('');
  const [created, setCreated] = useState('');
  const term = query.trim().toLocaleLowerCase('ru');
  const matched = items?.filter(item => (categoryTrail(items,item) + ' ' + item.slug).toLocaleLowerCase('ru').includes(term)) ?? [];
  async function create(event:SyntheticEvent) {
    event.preventDefault();
    if (!canCreate || saving.current) return;
    saving.current = true;
    setBusy(true);
    setSaveError('');
    setCreated('');
    try {
      const {error} = await blogDb.from('categories').insert({name:name.trim(),slug:slugify(name.trim()),parent_id:parent||null});
      if (error) throw error;
      setCreated('Создана рубрика: ' + name.trim());
      setName('');
      setQuery('');
      await load();
    } catch (error) {
      setSaveError('Не удалось создать рубрику: ' + message(error));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return <main className="blog-container blog-admin-main blog-category-page">
    <h1>Рубрики</h1>
    <div className="blog-category-layout">
      <form className="blog-admin-form" onSubmit={create} aria-busy={busy}>
        <h2>Новая рубрика</h2>
        {created && <output className="blog-notice">{created}</output>}
        <label>Название<input required value={name} disabled={busy} onChange={e=>{setName(e.target.value);setSaveError('');}} /></label>
        {duplicate && <output className="blog-error">Рубрика с таким адресом уже есть.</output>}
        {name && !valid && <p className="blog-error">Введите название буквами или цифрами.</p>}
        <label>Родительская рубрика<select value={parent} disabled={items===null || busy} onChange={e=>setParent(e.target.value)}><option value="">Нет</option>{items?.map(item=><option key={item.id} value={item.id}>{categoryTrail(items || [],item)}</option>)}</select></label>
        {saveError && <p className="blog-error" role="alert">{saveError}</p>}
        <button className="blog-button" disabled={!canCreate}>{busy?'Создаём рубрику…':'Создать рубрику'}</button>
      </form>
      <section className="blog-category-browser"><h2>Список рубрик</h2>
      {items && items.length > 1 && <label>Найти рубрику<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Название или адрес" /></label>}
      <div className="blog-admin-list" aria-busy={items===null && !loadError}>
        {loadError ? <div className="blog-dashboard-state"><p className="blog-error" role="alert">{loadError}</p><button className="blog-button" onClick={()=>void load()}>Повторить загрузку</button></div>
          : items===null ? <output>Загружаем рубрики…</output>
          : matched.length ? matched.map(item=><div key={item.id}>{categoryTrail(items || [],item)}<small>{item.slug}</small></div>)
          : items.length ? <div><p>Рубрики не найдены</p><button type="button" className="blog-button" onClick={()=>setQuery('')}>Сбросить поиск</button></div> : <p>Рубрик пока нет.</p>}
      </div></section>
    </div>
  </main>;
}

const editorStamp=(...fields:unknown[])=>JSON.stringify(fields)
function ArticleEditor({onDirty}:{onDirty:(value:boolean)=>void}) {
  const { pathname, state: originState } = useLocation()
  const backToList = articleListHref(originState?.listSearch)
  const [params] = useSearchParams(); const editing = /\/edit\/?$/.test(pathname); const id = params.get('id')?.trim() || null; const navigate=useNavigate(); const [loadedId,setLoadedId]=useState<string | null | undefined>(undefined); const [error,setError]=useState(''); const [notice,setNotice]=useState(''); const [busy,setBusy]=useState(false); const [title,setTitle]=useState(''); const [slug,setSlug]=useState(''); const [excerpt,setExcerpt]=useState(''); const [categoryId,setCategoryId]=useState(''); const [categories,setCategories]=useState<Category[]>([]); const [json,setJson]=useState<Record<string,unknown>>(emptyDoc); const [status,setStatus]=useState<'draft'|'published'>('draft'); const [coverUrl,setCoverUrl]=useState(''); const [coverAlt,setCoverAlt]=useState(''); const [seoTitle,setSeoTitle]=useState(''); const [seoDescription,setSeoDescription]=useState(''); const [recommendations,setRecommendations]=useState<string[]>(['','','']); const [published,setPublished]=useState<Article[]>([]); const [preview,setPreview]=useState(false)
  const [baseline,setBaseline]=useState<string|null>(null)
  const stamp=editorStamp(title,slug,excerpt,categoryId,json,status,coverUrl,coverAlt,seoTitle,seoDescription,recommendations)
  const dirty=baseline!==null&&stamp!==baseline
  useEffect(()=>{onDirty(dirty)},[dirty,onDirty])
  useEffect(()=>()=>onDirty(false),[onDirty])
  useEffect(()=>{
    if(!dirty)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  const previewHead = useRef<HTMLHeadingElement>(null)
  const previewButton = useRef<HTMLButtonElement>(null)
  const hadPreview = useRef(false)
  useEffect(() => {
    if (preview) { hadPreview.current = true; previewHead.current?.focus(); previewHead.current?.scrollIntoView({block:'center',behavior:'instant'}) }
    else if (hadPreview.current) { hadPreview.current = false; previewButton.current?.focus(); }
  }, [preview])
  // После частичного успеха меняем URL, но не затираем выбранные рекомендации повторным чтением.
  const [savedSlug,setSavedSlug] = useState('');
  const [categoryRefresh, setCategoryRefresh] = useState(false)
  const [categoryNote, setCategoryNote] = useState('')
  async function refreshCategories() {
    if (categoryRefresh) return
    setCategoryRefresh(true); setCategoryNote('')
    try {
      const result = await blogDb.from('categories').select('id,name,slug,parent_id,description,sort_order').order('sort_order')
      if (result.error) throw result.error
      setCategories((result.data || []) as Category[]); setCategoryNote('Список рубрик обновлен.')
    } catch { setCategoryNote('Не удалось обновить рубрики. Введенный текст остался в форме.') }
    finally { setCategoryRefresh(false) }
  }
  const [coverError,setCoverError] = useState('');
  const [unpublish,setUnpublish] = useState(false);
  const justCreated = useRef<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  useEffect(()=>{
    if (editing && !id) return
    if (id && justCreated.current === id) {
      justCreated.current = null
      return
    }
    let stale = false
    void (async () => {
      const [cat, other, rec] = await Promise.all([
        blogDb.from('categories').select('id,name,slug,parent_id,description,sort_order').order('sort_order'),
        blogDb.from('articles').select('id,title,slug,status').eq('status','published'),
        id ? blogDb.from('article_recommendations').select('recommended_article_id,sort_order').eq('article_id',id).order('sort_order') : Promise.resolve({data:[],error:null}),
      ])
      if (stale) return
      // Сохранение заменяет связи целиком: сбой чтения нельзя принимать за пустой выбор.
      if (rec.error || other.error || !rec.data || !other.data) {
        setError('Не удалось загрузить рекомендации. Чтобы не потерять ваш выбор, откройте статью ещё раз.')
        return
      }
      if (cat.error) { setError('Не удалось загрузить рубрики: ' + cat.error.message); return }
      setCategories((cat.data || []) as Category[])
      setPublished((other.data || []) as Article[])
      const initialRecommendations=[0,1,2].map(index => rec.data?.find(item => item.sort_order === index)?.recommended_article_id || '')
      setRecommendations(initialRecommendations)
      if (id) {
        const { data, error } = await blogDb.from('articles').select('id,title,slug,excerpt,category_id,content_json,status,cover_image_url,cover_image_alt,seo_title,seo_description').eq('id',id).single()
        if (stale) return
        if (error) { setError(error.message); return }
        setTitle(data.title)
        setSlug(data.slug)
        setSavedSlug(data.slug)
        setExcerpt(data.excerpt)
        setCategoryId(data.category_id)
        setJson(data.content_json as Record<string,unknown>)
        setStatus(data.status)
        setCoverUrl(data.cover_image_url || '')
        setCoverAlt(data.cover_image_alt || '')
        setSeoTitle(data.seo_title || '')
        setSeoDescription(data.seo_description || '')
        setBaseline(editorStamp(data.title,data.slug,data.excerpt,data.category_id,data.content_json,data.status,data.cover_image_url||'',data.cover_image_alt||'',data.seo_title||'',data.seo_description||'',initialRecommendations))
      }else{
        setTitle('');setSlug('');setSavedSlug('');setExcerpt('');setCategoryId('');setJson(emptyDoc);setStatus('draft');setCoverUrl('');setCoverAlt('');setSeoTitle('');setSeoDescription('')
        setBaseline(editorStamp('','','','',emptyDoc,'draft','','','','',initialRecommendations))
      }
      setLoadedId(id)
    })().catch(cause => { if (!stale) setError('Не удалось загрузить статью: ' + message(cause)) })
    return () => { stale = true }
  }, [editing, id, loadAttempt])
  type SaveMode = 'draft' | 'published'
  const [feedback, setFeedback] = useState<{ failed: boolean; text: string; validation?: SaveMode } | null>(null)
  function validation(mode: SaveMode) {
    if (!title.trim() && !categoryId) return 'Укажите заголовок и рубрику'
    if (!title.trim()) return 'Укажите заголовок статьи.'
    if (!slugify(slug || title.trim())) return 'Укажите адрес статьи буквами или цифрами.'
    if (!categoryId) return 'Выберите рубрику.'
    if (mode === 'published' && !articlePlainText(json)) return 'Добавьте текст статьи'
    const selected = recommendations.filter(Boolean)
    if (new Set(selected).size !== selected.length || (id && selected.includes(id))) return 'Рекомендации не должны повторяться'
    if(selected.some(value=>!published.some(item=>item.id===value)))return 'Замените недоступную рекомендацию или выберите «Автоматически».'
    return null
  }
  // Draft errors describe the current fields. Transport and partial-save errors describe actual operations.
  const visibleText = feedback?.validation ? validation(feedback.validation) : feedback?.text
  const resultRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!feedback || !resultRef.current) return
    // Действия в конце длинной формы. Редактор должен увидеть итог, не разыскивая его в шапке.
    if (feedback.failed) resultRef.current.focus({ preventScroll: true })
    resultRef.current.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [feedback, id, loadedId])

  async function save(nextStatus: 'draft'|'published') {
    if (busy) return
    setError('')
    setNotice('')
    const cleanTitle = title.trim()
    const cleanSlug = slugify(slug || cleanTitle)
    const selected = recommendations.filter(Boolean)
    const fail = (text: string) => setFeedback({ failed: true, text })
    const invalid = validation(nextStatus)
    if (invalid) {
      setFeedback({ failed: true, text: invalid, validation: nextStatus })
      return
    }
    setBusy(true)
    setFeedback(null)
    let savedId: string | null = null
    try {
      const content = renderContent(json)
      const payload = {title:cleanTitle,slug:cleanSlug,excerpt:excerpt.trim()||suggestedExcerpt(json),category_id:categoryId,content_json:json,content_html:content.html,toc_json:content.headings,reading_time_minutes:Math.max(1,Math.ceil(articlePlainText(json).split(/\s+/).length/180)),status:nextStatus,cover_image_url:coverUrl||null,cover_image_alt:coverAlt||null,seo_title:seoTitle||null,seo_description:seoDescription||null}
      const result = id
        ? await blogDb.from('articles').update(payload).eq('id',id).select('id').single()
        : await blogDb.from('articles').insert(payload).select('id').single()
      if (result.error) throw result.error
      const articleId = result.data.id
      savedId = articleId
      setSlug(cleanSlug)
      setSavedSlug(cleanSlug)
      setStatus(nextStatus)
      setUnpublish(false)
      const deletion = await blogDb.from('article_recommendations').delete().eq('article_id',articleId)
      if (deletion.error) throw deletion.error
      if (selected.length) {
        const insertion = await blogDb.from('article_recommendations').insert(selected.map((recommended_article_id,sort_order)=>({article_id:articleId,recommended_article_id,sort_order})))
        if (insertion.error) throw insertion.error
      }
      setBaseline(editorStamp(title,cleanSlug,excerpt,categoryId,json,nextStatus,coverUrl,coverAlt,seoTitle,seoDescription,recommendations))
      setFeedback({ failed: false, text: nextStatus === 'published' ? 'Опубликовано. Статья появится на сайте после обновления GitHub Pages.' : 'Черновик сохранён.' })
      if (!id || /\/new\/?$/.test(pathname)) void navigate(`/blog/admin/articles/edit/?id=${articleId}`,{replace:true,state:originState})
    } catch {
      if (savedId) {
        if (!id) {
          justCreated.current = savedId
          setLoadedId(savedId)
          // Смена пути перемонтирует редактор. Сохраняем ID в адресе для перезагрузки,
          // а на канонический /edit переходим после успешной записи рекомендаций.
          void navigate({ search: new URLSearchParams({ id: savedId }).toString() }, { replace: true, state:originState })
        }
        const saved = nextStatus === 'published' ? 'Статья опубликована.' : 'Черновик сохранён.'
        const action = nextStatus === 'published' ? 'Обновить' : 'Сохранить'
        return fail(`${saved} Не удалось сохранить рекомендации. Нажмите «${action}».`)
      }
      fail(nextStatus === 'published'
        ? 'Публикация не подтверждена. Перед повтором проверьте список статей.'
        : 'Сохранение не подтверждено. Перед повтором проверьте список статей.')
    } finally { setBusy(false) }
  }
  async function upload(file:File,alt:string,caption:string,cover=false){if(!alt.trim())throw new Error('Опишите изображение');const optimized=await compressImage(file,cover);const articleId=id||crypto.randomUUID();const path=`articles/${articleId}/${crypto.randomUUID()}.webp`;const {error:uploadError}=await blogDb.storage.from('article-images').upload(path,optimized.file,{contentType:'image/webp'});if(uploadError)throw uploadError;const url=blogDb.storage.from('article-images').getPublicUrl(path).data.publicUrl;const {data,error}=await blogDb.from('media').insert({article_id:id||null,storage_path:path,public_url:url,alt:alt.trim(),caption:caption||null,width:optimized.width,height:optimized.height,file_size:optimized.file.size,mime_type:'image/webp',status:'attached'}).select('id').single();if(error)throw error;setNotice(`Изображение сжато до ${Math.round(optimized.file.size/1024)} КБ`);return {id:data.id,url,width:optimized.width,height:optimized.height}}
  async function deleteImage(mediaId:string){const {data}=await blogDb.from('media').select('storage_path').eq('id',mediaId).maybeSingle();if(data){await blogDb.storage.from('article-images').remove([data.storage_path]);await blogDb.from('media').delete().eq('id',mediaId)}}
  if (editing && !id) return <main className="blog-container blog-admin-main">
    <section className="blog-editor-recovery"><h1>Статья не выбрана</h1><p>Откройте нужную статью из списка.</p><Link className="blog-button" to={backToList}>Все статьи</Link></section>
  </main>
  if (loadedId !== id) return <main className="blog-container blog-admin-main">
    <section className="blog-editor-recovery">
      <h1>{editing?'Редактировать статью':'Новая статья'}</h1>
    {error ? <>
      <p className="blog-error blog-save-error" role="alert">{error}</p>
      <button className="blog-button" onClick={() => { setError(''); setLoadAttempt(attempt => attempt + 1) }}>Повторить загрузку</button>
    </> : <output>Загружаем редактор…</output>}
    </section>
  </main>
  const previewHtml=preview?renderContent(json).html:''
  const actions = <>
    {feedback && visibleText && <div ref={resultRef} tabIndex={-1} role={feedback.failed ? 'alert' : 'status'}
      className={feedback.failed ? 'blog-save-error blog-error' : 'blog-notice'}>{visibleText}</div>}
    <div className={preview ? 'blog-preview-actions' : 'blog-actions'} aria-busy={busy}>
      {preview && <button disabled={busy} onClick={() => setPreview(false)}><Icon name="back" size={18} /> Редактировать</button>}
      {unpublish && status === 'published' ? <div className="blog-unpublish-confirm">
        <p>Перевести статью в черновики?</p>
        <button disabled={busy} onClick={()=>setUnpublish(false)}>Отмена</button>
        <button disabled={busy} onClick={()=>void save('draft')}>В черновики</button>
      </div> : <button disabled={busy} onClick={() => status==='published'?setUnpublish(true):void save('draft')}>{status==='published'?'Снять с публикации':'Сохранить'}</button>}
      {!preview && <button ref={previewButton} disabled={busy} onClick={() => setPreview(true)}>Предпросмотр</button>}
      <button className="blog-button" disabled={busy} onClick={() => void save('published')}>{status === 'published' ? 'Обновить' : 'Опубликовать'}</button>
      {!preview && status === 'published' && <Link to={articlePath({slug:savedSlug})}>Открыть статью</Link>}
    </div>
  </>
  return <main className="blog-container blog-admin-main"><div className="blog-admin-title"><h1>{id?'Редактировать статью':'Новая статья'}</h1><Link to={backToList}>Все статьи</Link></div><p className="blog-editor-status">{id ? (status === 'published' ? 'Опубликованная статья' : 'Черновик') : 'Новый черновик · еще не сохранен'}</p>{dirty&&<output className="blog-editor-dirty">Есть несохраненные изменения</output>}{error&&<p role="alert" className="blog-error">{error}</p>}{notice&&<output className="blog-notice">{notice}</output>}{preview?<>{actions}<article className="blog-article"><h1 ref={previewHead} tabIndex={-1}>{title.trim() || 'Статья без заголовка'}</h1><p className="blog-lead">{excerpt.trim() || suggestedExcerpt(json)}</p>{coverUrl && <img className="blog-cover-preview" src={coverUrl} alt={coverAlt} />}<div className="article-body" dangerouslySetInnerHTML={{__html:previewHtml}} /></article></>:<div className="blog-admin-form blog-editor-layout"><div className="blog-editor-writing"><section className="blog-editor-main"><h2>Основное</h2><label>Заголовок<input value={title} onChange={e=>setTitle(e.target.value)} /></label><label>Адрес статьи<input value={slug} onChange={e=>setSlug(e.target.value)} placeholder={slugify(title)} />{slugify(slug||title)&&<small className="blog-slug-preview">Адрес: /blog/articles/{slugify(slug||title)}/</small>}</label><label>Рубрика<select value={categoryId} onChange={e=>setCategoryId(e.target.value)}><option value="">Выберите рубрику</option>{categories.map(item=><option key={item.id} value={item.id}>{categoryTrail(categories,item)}</option>)}</select></label><label>Краткое описание<textarea value={excerpt} onChange={e=>setExcerpt(e.target.value)} /></label><details className="blog-rubric-tools"><summary>Управление рубриками<Icon name="down"/></summary><p>Создайте рубрику в другой вкладке, затем обновите список. Статья останется здесь.</p><div><Link to="/blog/admin/categories/" target="_blank" rel="noopener noreferrer">Создать рубрику</Link><button type="button" disabled={categoryRefresh} onClick={()=>void refreshCategories()}>{categoryRefresh?'Обновляем…':'Обновить рубрики'}</button></div>{categoryNote && <output>{categoryNote}</output>}</details></section><section><h2>Текст статьи</h2><Suspense fallback={<p>Загрузка редактора…</p>}><RichEditor initial={json} onChange={setJson} onUpload={upload} onDeleteImage={deleteImage} /></Suspense></section></div><div className="blog-editor-settings"><section><h2>Обложка</h2><label>Описание изображения<input value={coverAlt} onChange={e=>setCoverAlt(e.target.value)} /></label><label>Выбрать изображение<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp,image/avif" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;e.currentTarget.value='';setCoverError('');setNotice('');setBusy(true);try{const media=await upload(file,coverAlt,'',true);setCoverUrl(media.url)}catch(cause){setCoverError(message(cause))}finally{setBusy(false)}}} /></label>{coverError&&<p role="alert" className="blog-error">{coverError}</p>}{coverUrl&&<><img className="blog-cover-preview" src={coverUrl} alt={coverAlt} /><button type="button" disabled={busy} onClick={()=>{setCoverUrl('');setCoverError('');setCoverAlt('');setNotice('Обложка убрана из формы. Сохраните изменения.')}}>Убрать обложку</button></>}</section><section><h2>Рекомендованные статьи</h2>{recommendations.map((value,index)=><label key={index}>Статья {index+1}<select value={value} onChange={e=>setRecommendations(current=>current.map((item,i)=>i===index?e.target.value:item))}><option value="">Автоматически</option>{value&&!published.some(item=>item.id===value)&&<option value={value}>Недоступная статья — замените</option>}{published.filter(item=>item.id!==id&&!recommendations.some((selected,i)=>i!==index&&selected===item.id)).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>)}</section><section><h2>SEO</h2><label>Заголовок для поиска<input value={seoTitle} onChange={e=>setSeoTitle(e.target.value)} /></label><label>Описание для поиска<textarea value={seoDescription} onChange={e=>setSeoDescription(e.target.value)} /></label></section>{actions}</div></div>}</main> }

function UnsavedDialog({onStay,onLeave}:{onStay:()=>void,onLeave:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const node=dialog.current;if(node&&!node.open)node.showModal();return()=>{if(node?.open)node.close()}},[])
  return <dialog ref={dialog} className="blog-unsaved-dialog" aria-labelledby="blog-unsaved-title" onCancel={event=>{event.preventDefault();onStay()}}>
    <h2 id="blog-unsaved-title">Несохраненные изменения</h2><p>Если уйти сейчас, введенные изменения могут потеряться.</p>
    <div><button type="button" autoFocus onClick={onStay}>Продолжить редактирование</button><button type="button" className="blog-button" onClick={onLeave}>Уйти без сохранения</button></div>
  </dialog>
}
export function AdminBlog({ page }: { page: 'login'|'dashboard'|'articles'|'new'|'edit'|'categories' }) {
  const [authorized,setAuthorized]=useState<boolean|null>(null)
  const [dirty,setDirty]=useState(false)
  const [leave,setLeave]=useState<{to:string|null}|null>(null)
  const navigate=useNavigate()
  async function exit(){await blogDb.auth.signOut();void navigate('/blog/admin/login/')}
  useEffect(()=>{if(page==='login')return;void (async()=>{const {data:{user}}=await blogDb.auth.getUser();if(!user){setAuthorized(false);return}const {data,error}=await blogDb.rpc('is_blog_admin');setAuthorized(!error&&data===true)})()},[page])
  if(page==='login')return <Login />
  if(authorized===null)return <div className="blog-root blog-admin ym-hide-content ym-disable-keys"><p className="blog-container">Проверяем доступ…</p></div>
  if(!authorized)return <Navigate to="/blog/admin/login/" replace />
  function guard(event:MouseEvent<HTMLDivElement>){
    if(!dirty||event.defaultPrevented||event.button!==0||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return
    const anchor=(event.target instanceof Element?event.target.closest('a[href]'):null) as HTMLAnchorElement|null
    if(!anchor||anchor.target&&anchor.target!=='_self'||anchor.origin!==window.location.origin||anchor.pathname===window.location.pathname&&anchor.search===window.location.search)return
    const base=import.meta.env.BASE_URL.replace(/\/$/,'')
    const target=base&&anchor.pathname.startsWith(base+'/')?anchor.pathname.slice(base.length):anchor.pathname
    event.preventDefault();setLeave({to:target+anchor.search+anchor.hash})
  }
  return <div className="blog-root blog-admin ym-hide-content ym-disable-keys" onClickCapture={guard}>
    <AdminNav onExit={()=>{if(dirty)setLeave({to:null});else void exit()}}/>{page==='dashboard'?<Dashboard />:page==='articles'?<ArticleList />:page==='categories'?<Categories />:<ArticleEditor onDirty={setDirty}/>}
    {leave&&<UnsavedDialog onStay={()=>setLeave(null)} onLeave={()=>{const to=leave.to;setLeave(null);setDirty(false);if(to)void navigate(to);else void exit()}}/>}
  </div>
}
