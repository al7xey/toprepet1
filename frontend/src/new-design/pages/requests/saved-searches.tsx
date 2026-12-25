import {useLayoutEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {api,ApiError} from '../../api';
import {useMutation,useQuery} from '../../api/hooks';
import type {SavedRequestChange, SavedRequestMatch, SavedRequestSearches} from '../../api/types';
import {Button,Card,Checkbox,Note,QueryView,SelectField,TextField} from '../../ui';
import {lessonWhenLabel} from '../../lib/format';
import {budgetText} from './parts';
import './saved-searches.css';

type Search = SavedRequestSearches['searches'][number];
function label(s:Search) {
  return [s.subject || 'Все предметы', s.minBudget ? 'от '+s.minBudget+' ₽' : '', s.duration ? s.duration+' мин' : ''].filter(Boolean).join(' · ');
}

function SavedMatch({match}:{match:SavedRequestMatch}) {
  const hasBudgetInfo=match.budgetMin!==undefined||match.budgetMax!==undefined;
  const price=budgetText({budgetMin:match.budgetMin??null,budgetMax:match.budgetMax??null,
    budgetDurationMin:match.budgetDurationMin??null,strictBudget:match.strictBudget??false});
  const budget=price
    ? price+(!match.budgetDurationMin&&!match.strictBudget?' · длительность не указана':'')
    : 'Бюджет не указан'+(match.budgetDurationMin?' · '+match.budgetDurationMin+' мин':'');
  const deadline=match.expiresAt&&Number.isFinite(Date.parse(match.expiresAt))?match.expiresAt:null;
  const info='saved-match-'+match.id;
  return <li><Link className="p-saved-match" to={'/tutor/requests/'+encodeURIComponent(match.id)}
    aria-label={match.subject} aria-describedby={hasBudgetInfo||deadline?info:undefined}>
    <strong>{match.subject}</strong>
    {(hasBudgetInfo||deadline)&&<span id={info} className="p-saved-match-info">
      {hasBudgetInfo&&<span className="p-saved-match-budget">{budget}</span>}
      {deadline&&<time dateTime={deadline}>До {lessonWhenLabel(deadline)}</time>}
    </span>}
  </Link></li>;
}

export function SavedSearchPanel({fromDigest,onOpenChange}:{fromDigest:boolean;onOpenChange?:(open:boolean)=>void}) {
  const [open,setOpen]=useState(fromDigest);
  useLayoutEffect(()=>{onOpenChange?.(open);return()=>onOpenChange?.(false);},[open,onOpenChange]);
  return <Card><details open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Сохранённые поиски</summary>
    {open && <SavedSearchForm fromDigest={fromDigest}/>}
  </details></Card>;
}

function SavedSearchForm({fromDigest}:{fromDigest:boolean}) {
  const [pendingConsent,setPendingConsent]=useState<boolean|null>(null);
  const [refreshRequired,setRefreshRequired]=useState(false);
  const errorNote=useRef<HTMLDivElement>(null);
  const [page,setPage]=useState(1), [last,setLast]=useState(fromDigest);
  const state=useQuery('saved-request-searches:'+page,()=>api.savedRequestSearches!(page));
  const [subject,setSubject]=useState(''), [budget,setBudget]=useState(''), [duration,setDuration]=useState('');
  const update=useMutation(async (action:SavedRequestChange)=>{
    if (!state.data) return;
    try {
      const result=await api.changeSavedRequests!(action,state.data.revision);
      if (page===1) state.setData(result); else setPage(1);
    } catch (problem) {
      // A stale revision or uncertain delivery must be reconciled by reading
      // the current state, not by repeating or automatically applying a write.
      if (!(problem instanceof ApiError) || problem.status===409 || problem.status<=0 || problem.status>=500)
        setRefreshRequired(true);
      throw problem;
    }
  },'Не удалось подтвердить изменения. Обновите список.');
  const busy=update.pending||state.loading||!!state.error||refreshRequired;
  const refresh=()=>{
    update.reset();
    setRefreshRequired(false);
    state.reload();
  };
  useLayoutEffect(()=>{
    if(!update.error) return;
    const note=errorNote.current, rect=note?.getBoundingClientRect();
    const dock=document.querySelector('.trk-tabbar')?.getBoundingClientRect();
    const bottom=dock?.height ? dock.top : window.innerHeight;
    if(rect&&(rect.top<0||rect.bottom>bottom))
      note?.scrollIntoView({block:'center',behavior:'instant'});
  },[update.error]);
  return <QueryView query={state}>{s=>{
    const items=last?s.lastDigest:s.matches, total=last?s.lastDigestCount:s.count;
    const missingSubject=Boolean(subject&&!s.subjects.includes(subject));
    return <div className="trk-form">
      <SelectField label="Предмет поиска" value={subject} options={[{value:'',label:'Все предметы'},...s.subjects,...(missingSubject?[{value:subject,label:subject+' (не в вашей анкете)'}]:[])]} onChange={e=>setSubject(e.target.value)} />
      <TextField label="Бюджет ученика от, ₽" type="number" inputMode="numeric" min="1" max="1000000" value={budget} onChange={e=>setBudget(e.target.value)} />
      <SelectField label="Длительность занятия" value={duration} options={[{value:'',label:'Любая'},...[30,45,60,90,120].map(x=>({value:String(x),label:x+' мин'}))]} onChange={e=>setDuration(e.target.value)} />
      {budget && !duration && <small>Для бюджета выберите длительность занятия.</small>}
      {missingSubject && <small>Выберите предмет из вашей анкеты.</small>}
      {update.error && <div ref={errorNote}><Note tone="bad" action={refreshRequired?<Button variant="line" size="s" disabled={state.loading} onClick={refresh}>Обновить список</Button>:undefined}>{update.error}</Note></div>}
      {state.loading && <output className="muted sm">Обновляем список…</output>}
      <Button size="s" disabled={busy || missingSubject || Boolean(budget && (!duration || Number(budget)<1 || Number(budget)>1000000 || !Number.isInteger(Number(budget))))} onClick={()=>void update.run({action:'add',subject,minBudget:budget?Number(budget):null,duration:duration?Number(duration):null})}>Сохранить поиск</Button>
      {s.searches.length>0 && <ul>{s.searches.map(f=><li key={f.id}>{label(f)} <Button size="s" variant="line" aria-label={'Удалить поиск: '+label(f)} disabled={busy} onClick={()=>void update.run({action:'remove',id:f.id})}>Удалить</Button></li>)}</ul>}
      <Checkbox checked={pendingConsent ?? s.digestEnabled} disabled={busy} onChange={enabled=>{setPendingConsent(enabled);void update.run({action:'digest',enabled}).finally(()=>setPendingConsent(null));}}>Ежедневная сводка в уведомлениях</Checkbox>
      {pendingConsent!==null && <output>Сохраняем выбор…</output>}
      {s.paused && s.digestEnabled && <p>Сводка на паузе, пока набор закрыт.</p>}
      {s.searches.length>0 && <>
        <h3>{last?'Последняя сводка':'Подходящие заявки'}: {total}</h3>
        {(last ? s.count>0 : s.lastDigestCount>0) && <Button variant="line" size="s" disabled={busy} onClick={()=>{setLast(!last);setPage(1);}}>{last?'Все совпадения':'Последняя сводка'}</Button>}
        {total===0 && <p>{last ? 'В этой сводке нет действующих заявок.' : 'Сейчас нет действующих совпадений.'}</p>}
        <ul className="p-saved-matches" aria-label={last?'Заявки из сводки':'Подходящие заявки'}>{items.map(x=><SavedMatch key={x.id} match={x}/>)}</ul>
        {total>25 && <div className="trk-actions"><Button size="s" disabled={busy||page===1} onClick={()=>setPage(page-1)}>Назад</Button><Button size="s" disabled={busy||page*25>=total} onClick={()=>setPage(page+1)}>Дальше</Button></div>}
      </>}
    </div>;
  }}</QueryView>;
}
