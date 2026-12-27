import {useState,useRef} from 'react';
import {api} from '../api';
import {Button,Icon,IconButton,TextField,SearchField} from './index';
import {DisclosureSummary} from './disclosure';
import './difficult-topics.css';
type Topic={id:string;title:string};
const storage='toprepet-guest-topic-labels-v1';
function guestTopics():Topic[]{
  const data:unknown=JSON.parse(localStorage.getItem(storage)??'[]');
  if(!Array.isArray(data))return [];
  return data.filter((v):v is Topic=>v && typeof v.id==='string' && typeof v.title==='string' && [...v.title].length<=100).slice(0,30).map(({id,title})=>({id,title}));
}
export function DifficultTopics({guest,draft}:{guest:boolean;draft:(s:string)=>void}){
  const [topics,setTopics]=useState<Topic[]>([]),[title,setTitle]=useState(''),[pending,setPending]=useState(false),[loading,setLoading]=useState(false),[loadError,setLoadError]=useState(false),[filter,setFilter]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const version=useRef(0), working=useRef(false);
  const normalizedTitle=title.trim().replace(/\s+/g,' ');
  const length=[...normalizedTitle].length;
  const read=async()=>guest?guestTopics():await api.listDifficultTopics!();
  const reload = async () => {
    const key=++version.current;
    setLoading(true);setLoadError(false);
    try {const rows=await read();if(key===version.current){setTopics(rows);setLoadError(false);}}
    catch {if(key===version.current)setLoadError(true);}
    finally {if(key===version.current)setLoading(false);}
  };
  const visible=topics.filter(row=>row.title.toLocaleLowerCase('ru').includes(filter.trim().toLocaleLowerCase('ru')));

  const run=async(fn:()=>Promise<void>)=>{if(working.current)return;working.current=true;++version.current;setLoading(false);setLoadError(false);setPending(true);setError('');setNotice('');try{await fn();}catch(e){setError(e instanceof Error && /^(Введите|Уже сохранено)/.test(e.message) ? e.message : 'Список тем недоступен. Попробуйте ещё раз.');}finally{working.current=false;setPending(false);}};
  if(!guest && !api.listDifficultTopics)return null;
  const add=async()=>{
    const text=title.trim().replace(/\s+/g,' ');if(!text || [...text].length>100)throw new Error('Введите название до 100 символов.');
    if(guest){
      const rows=guestTopics();
      if(rows.some(r=>r.title.toLocaleLowerCase()===text.toLocaleLowerCase())){setNotice('Эта тема уже сохранена.');return;}
      {
        if(rows.length>=30)throw new Error('Уже сохранено 30 тем. Удалите ненужную тему.');
        localStorage.setItem(storage,JSON.stringify([{id:crypto.randomUUID(),title:text},...rows]));
      }
    }else await api.saveDifficultTopic!(text);
    setTopics(await read());setTitle('');setNotice('Тема сохранена.');
  };
  const remove=async(id:string)=>{if(guest)localStorage.setItem(storage,JSON.stringify(guestTopics().filter(t=>t.id!==id)));else await api.removeDifficultTopic!(id);setTopics(await read());};
  return <details className="as-topics" onToggle={e=>{if(e.currentTarget.open)void reload();}}>
    <DisclosureSummary>Сложные темы</DisclosureSummary>
    <TextField label="Название темы" type="text" value={title} disabled={pending} hint={length>=80?`${length} из 100 символов`:undefined} error={length>100?'Сократите название до 100 символов.':undefined} onChange={e=>{setTitle(e.target.value);setError('');setNotice('');}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();if(length&&length<=100&&!pending)void run(add);}}} placeholder="Например, формула Виета" />
    <Button type="button" variant="line" size="s" disabled={!length||length>100||pending} onClick={()=>void run(add)}>Сохранить тему</Button>
    <p className="muted as-topic-hint">{guest?'Только на этом устройстве.':'Названия тем сохраняются в профиле.'}</p>
    {loading&&<output>Загружаем темы…</output>}
    {loadError&&<div className="as-topic-recovery"><p role="alert">Список тем недоступен. Попробуйте ещё раз.</p><Button variant="line" size="s" disabled={pending} onClick={()=>void reload()}>Повторить загрузку</Button></div>}
    {error&&<p role="alert">{error}</p>}{notice&&<output>{notice}</output>}
    {!loadError&&topics.length>=7&&<SearchField label="Поиск сохраненных тем" placeholder="Поиск тем" value={filter} onChange={setFilter}/>}
    {!loadError&&filter&&topics.length>=7&&visible.length===0&&<output>Темы не найдены.</output>}
    {!loadError&&(topics.length>=7?visible:topics).length>0&&<ul className={topics.length>=7?'as-topic-list-long':undefined}>{(topics.length>=7?visible:topics).map(t=><li key={t.id}>
      <button className="as-topic-pick" type="button" onClick={()=>draft(t.title)}><span>{t.title}</span><Icon name="right" size={16} /></button>
      <IconButton icon="trash" label={'Удалить тему: '+t.title} disabled={pending} onClick={()=>void run(()=>remove(t.id))} />
    </li>)}</ul>}
  </details>;
}
