import {useState} from 'react';
import {api} from '../../api';
import {useMutation,useQuery} from '../../api/hooks';
import type {SavedRequestChange, SavedRequestSearches} from '../../api/types';
import {Button,Card,Checkbox,FormError,QueryView,SelectField,TextField} from '../../ui';

type Search = SavedRequestSearches['searches'][number];
function label(s:Search) {
  return [s.subject || 'Все предметы', s.minBudget ? 'от '+s.minBudget+' ₽' : '', s.duration ? s.duration+' мин' : ''].filter(Boolean).join(' · ');
}

export function SavedSearchPanel({fromDigest}:{fromDigest:boolean}) {
  const [open,setOpen]=useState(fromDigest);
  return <Card><details open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Сохранённые поиски</summary>
    {open && <SavedSearchForm fromDigest={fromDigest}/>}
  </details></Card>;
}

function SavedSearchForm({fromDigest}:{fromDigest:boolean}) {
  const [pendingConsent,setPendingConsent]=useState<boolean|null>(null);
  const [page,setPage]=useState(1), [last,setLast]=useState(fromDigest);
  const state=useQuery('saved-request-searches:'+page,()=>api.savedRequestSearches!(page));
  const [subject,setSubject]=useState(''), [budget,setBudget]=useState(''), [duration,setDuration]=useState('');
  const update=useMutation(async (action:SavedRequestChange)=>{
    if (!state.data) return;
    const result=await api.changeSavedRequests!(action,state.data.revision);
    if (page===1) state.setData(result); else setPage(1);
  });
  return <QueryView query={state}>{s=>{
    const items=last?s.lastDigest:s.matches, total=last?s.lastDigestCount:s.count;
    return <div className="trk-form">
      <SelectField label="Предмет поиска" value={subject} options={[{value:'',label:'Все предметы'},...s.subjects]} onChange={e=>setSubject(e.target.value)} />
      <TextField label="Бюджет ученика от, ₽" type="number" inputMode="numeric" min="1" max="1000000" value={budget} onChange={e=>setBudget(e.target.value)} />
      <SelectField label="Длительность занятия" value={duration} options={[{value:'',label:'Любая'},...[30,45,60,90,120].map(x=>({value:String(x),label:x+' мин'}))]} onChange={e=>setDuration(e.target.value)} />
      {budget && !duration && <small>Для бюджета выберите длительность занятия.</small>}
      <Button size="s" disabled={update.pending || Boolean(budget && (!duration || Number(budget)<1 || Number(budget)>1000000 || !Number.isInteger(Number(budget))))} onClick={()=>void update.run({action:'add',subject,minBudget:budget?Number(budget):null,duration:duration?Number(duration):null})}>Сохранить поиск</Button>
      {s.searches.length>0 && <ul>{s.searches.map(f=><li key={f.id}>{label(f)} <Button size="s" variant="line" aria-label={'Удалить поиск: '+label(f)} disabled={update.pending} onClick={()=>void update.run({action:'remove',id:f.id})}>Удалить</Button></li>)}</ul>}
      <Checkbox checked={pendingConsent ?? s.digestEnabled} disabled={update.pending} onChange={enabled=>{setPendingConsent(enabled);void update.run({action:'digest',enabled}).finally(()=>setPendingConsent(null));}}>Ежедневная сводка в уведомлениях</Checkbox>
      {pendingConsent!==null && <output>Сохраняем выбор…</output>}
      {s.paused && s.digestEnabled && <p>Сводка на паузе, пока набор закрыт.</p>}
      {update.error && <FormError error={update.error}/>}
      {s.searches.length>0 && <>
        <h3>{last?'Последняя сводка':'Подходящие заявки'}: {total}</h3>
        {(last ? s.count>0 : s.lastDigestCount>0) && <Button variant="line" size="s" onClick={()=>{setLast(!last);setPage(1);}}>{last?'Все совпадения':'Последняя сводка'}</Button>}
        {total===0 && <p>{last ? 'В этой сводке нет действующих заявок.' : 'Сейчас нет действующих совпадений.'}</p>}
        <ul>{items.map(x=><li key={x.id}><Button size="s" variant="line" to={'/tutor/requests/'+encodeURIComponent(x.id)}>{x.subject}</Button></li>)}</ul>
        {total>25 && <div className="trk-actions"><Button size="s" disabled={page===1} onClick={()=>setPage(page-1)}>Назад</Button><Button size="s" disabled={page*25>=total} onClick={()=>setPage(page+1)}>Дальше</Button></div>}
      </>}
    </div>;
  }}</QueryView>;
}
