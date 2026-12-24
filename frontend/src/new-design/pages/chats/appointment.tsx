import {useState} from 'react';
import {api} from '../../api';
import type {AppointmentSnapshot} from '../../api/types';
import {useMutation,useQuery} from '../../api/hooks';
import {Button,IconButton,Modal,SelectField,SlotPicker,FormError} from '../../ui';
import {bookingWhenLabel} from '../../lib/format';
import './appointment.css';
const format={online:'Онлайн',in_person:'Очно'};

const priceLabel=(price:number,minutes:number)=>price===0?`Бесплатно · ${minutes} минут.`:`Стоимость: ${price} ₽ за ${minutes} минут. Оплата напрямую.`;
const offerPriceLabel=(price:number)=>price===0?'Бесплатно.':`${price} ₽ напрямую репетитору.`;

function PickTime({id,snapshot,refresh}:{id:string;snapshot:AppointmentSnapshot;refresh:(s:AppointmentSnapshot)=>void}){
  const setup=snapshot.options!;
  const [subject,setSubject]=useState(setup.subjects[0]??''),[minutes,setMinutes]=useState(setup.durations[0]??60);
  const [kind,setKind]=useState(setup.formats[0]??'online'),[week,setWeek]=useState(0),[start,setStart]=useState('');
  const times=useQuery('appointment-times-'+id+':'+minutes+':'+week,()=>api.chatAppointment!(id,undefined,{minutes,week}));
  const fresh=times.data?.options,slots=times.data?.slots??[];
  const price=fresh?Math.round(fresh.rate*minutes/60):null;
  const send=useMutation(async()=>{
    try {
      refresh(await api.chatAppointment!(id,{action:'propose',revision:snapshot.offer?.revision??0,subject,minutes,format:kind,start,price}));
    } catch(error){times.reload();setStart('');throw error;}
  });
  return <div className="trk-form">
    <SelectField label="Предмет" value={subject} options={setup.subjects.map(x=>({value:x,label:x}))} onChange={e=>setSubject(e.target.value)}/>
    <div className="trk-appointment-terms">
    <SelectField label="Длительность" value={String(minutes)} options={setup.durations.map(x=>({value:String(x),label:x+' минут'}))} onChange={e=>{setMinutes(Number(e.target.value));setStart('');}}/>
    <SelectField label="Формат" value={kind} options={setup.formats.map(x=>({value:x,label:format[x]}))} onChange={e=>setKind(e.target.value as keyof typeof format)}/>
    </div>
    <section aria-label="Свободное время" className="trk-form">
      <div className="trk-date-toolbar">
        <strong aria-live="polite">{week===0?'Ближайшие 7 дней':'Через '+week+' нед.'}</strong>
        <div className="trk-date-arrows">
          <IconButton icon="back" label="Предыдущая неделя" disabled={week===0} onClick={()=>{setWeek(week-1);setStart('');}}/>
          <IconButton icon="right" label="Следующая неделя" disabled={week===12} onClick={()=>{setWeek(week+1);setStart('');}}/>
        </div>
      </div>
      {times.error?<Button variant="line" onClick={times.reload}>Ещё раз загрузить время</Button>:times.loading?
        <SlotPicker slots={[]} value={null} onChange={()=>{}} loading/>:slots.length>0?
        <SlotPicker key={minutes+':'+week} slots={slots.map(value=>({start:value,available:true}))} value={start||null}
          onChange={setStart} onDayChange={()=>setStart('')} timezoneInToolbar showTimezone={false}/>:
        <p>На этой неделе нет свободных окон. Выберите другую неделю или договоритесь в сообщениях.</p>}
    </section>
    {price!==null&&<p>{priceLabel(price,minutes)}</p>}
    <Button block loading={send.pending} disabled={times.loading||!!times.error||!subject||!start||!slots.includes(start)||!fresh?.formats.includes(kind)||!fresh.subjects.includes(subject)||price===null} onClick={()=>void send.run()}>Отправить предложение</Button>
    {send.error&&<FormError error={send.error}/>}
  </div>;
}

export function Appointment({id,role,latest}:{id:string;role:'student'|'tutor';latest?:string}){
  const [open,setOpen]=useState(false),[editing,setEditing]=useState(false);
  // A new chat event invalidates the snapshot; opening an existing thread does not itself send or reserve anything.
  const state=useQuery('chat-time-'+id+':'+(latest??''),()=>api.chatAppointment!(id));
  const row=state.data?.offer,setup=state.data?.options;
  const action=useMutation(async(verb:'accept'|'decline')=>{
    if(!row)return;
    try{state.setData(await api.chatAppointment!(id,{action:verb,revision:row.revision}));setEditing(false);}
    catch(error){state.reload();throw error;}
  });
  if(!open&&!row&&!setup)return null;
  const can=!!setup?.subjects.length&&!!setup?.formats.length&&!!setup?.durations.length;
  if(!open&&!row&&!can)return null;
  return <div className="tg-feedback">
    <Button size="s" variant="line" onClick={()=>{setOpen(true);setEditing(!row);action.reset();state.reload();}}>{row?.status==='pending'?'Предложение времени':row?.status==='accepted'?'Согласованное занятие':'Предложить время'}</Button>
    <Modal open={open} onClose={()=>setOpen(false)} title="Время занятия"><div className="trk-form">
      {state.error?<Button variant="line" onClick={state.reload}>Обновить предложение</Button>:!state.data?<output>Загрузка…</output>:<>
        {row&&!editing&&<>
          <strong>{row.subject} · {bookingWhenLabel(row.start)} МСК</strong>
          <p>{format[row.format]} · {row.minutes} мин · {offerPriceLabel(row.price)}</p>
          {row.status==='pending'?<>
            <p>{row.mine?'Ждём ответа собеседника.':'Собеседник предлагает это время.'} До подтверждения время свободно.</p>
            {!row.mine&&can&&<Button disabled={action.pending} onClick={()=>void action.run('accept')}>Подтвердить время</Button>}
            {!row.mine&&<Button variant="line" disabled={action.pending} onClick={()=>void action.run('decline')}>Отказаться</Button>}
          </>:row.status==='accepted'&&row.lesson?<Button to={(role==='tutor'?'/tutor/lessons/':'/me/lessons/')+row.lesson}>Открыть занятие</Button>:<p>Предложение отклонено.</p>}
          {can&&<Button variant="line" onClick={()=>{setEditing(true);action.reset();}}>Предложить другое время</Button>}
        </>}
        {can&&(!row||editing)&&<PickTime key={id+':'+(row?.revision??0)} id={id} snapshot={state.data}
          refresh={updated=>{state.setData(updated);setEditing(false);action.reset();}}/>}
        {!can&&<p>Новый вариант времени сейчас недоступен. Можно договориться в переписке.</p>}
        {action.error&&<FormError error={action.error}/>}
      </>}
    </div></Modal>
  </div>;
}
