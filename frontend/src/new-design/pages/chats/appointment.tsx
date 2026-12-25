import {useEffect,useRef,useState} from 'react';
import {api,ApiError} from '../../api';
import type {AppointmentSnapshot} from '../../api/types';
import {useMutation,useQuery} from '../../api/hooks';
import {Button,IconButton,Modal,SelectField,SlotPicker,FormError,Note} from '../../ui';
import {bookingWhenLabel} from '../../lib/format';
import './appointment.css';
const format={online:'Онлайн',in_person:'Очно'};

const priceLabel=(price:number,minutes:number)=>price===0?`Бесплатно · ${minutes} минут.`:`Стоимость: ${price} ₽ за ${minutes} минут. Оплата напрямую.`;
const offerPriceLabel=(price:number)=>price===0?'Бесплатно.':`${price} ₽ напрямую репетитору.`;
type Offer=AppointmentSnapshot['offer'];
const sameOffer=(a:Offer|undefined,b:Offer|undefined)=>{
  if(!a||!b)return !a&&!b;
  return a.revision===b.revision&&a.status===b.status&&a.mine===b.mine&&a.lesson===b.lesson
    &&a.start===b.start&&a.subject===b.subject&&a.minutes===b.minutes&&a.format===b.format&&a.price===b.price;
};
const uncertain=(error:unknown)=>!(error instanceof ApiError)||error.status===0||error.status>=500;
const deniedError=(error:unknown)=>error instanceof ApiError&&[401,403,404].includes(error.status);


function PickTime({id,snapshot,refresh,updateDraft,reloadSnapshot,snapshotRefreshing}:{id:string;snapshot:AppointmentSnapshot;refresh:(s:AppointmentSnapshot)=>void;updateDraft:(s:AppointmentSnapshot)=>void;reloadSnapshot:()=>void;snapshotRefreshing:boolean}){
  const setup=snapshot.options!;
  const previous=snapshot.offer;
  // A counterproposal normally changes only the time. Reuse the other
  // terms unless the tutor no longer offers them.
  const [subjectChoice,setSubject]=useState(previous&&setup.subjects.includes(previous.subject)?previous.subject:setup.subjects[0]??'');
  const [minutesChoice,setMinutes]=useState(previous&&setup.durations.includes(previous.minutes)?previous.minutes:setup.durations[0]??60);
  const [kindChoice,setKind]=useState(previous&&setup.formats.includes(previous.format)?previous.format:setup.formats[0]??'online');
  // If available terms change, derive valid choices without discarding the
  // user's other selections. A slot chosen for another duration is not valid.
  const subject=setup.subjects.includes(subjectChoice)?subjectChoice:setup.subjects[0]??'';
  const minutes=setup.durations.includes(minutesChoice)?minutesChoice:setup.durations[0]??60;
  const kind=setup.formats.includes(kindChoice)?kindChoice:setup.formats[0]??'online';
  const [week,setWeek]=useState(0),[pickedStart,setPickedStart]=useState<{value:string;minutes:number}|null>(null);
  const start=pickedStart?.minutes===minutes?pickedStart.value:'';
  const setStart=(value:string)=>setPickedStart(value?{value,minutes}:null);
  const times=useQuery('appointment-times-'+id+':'+minutes+':'+week,()=>api.chatAppointment!(id,undefined,{minutes,week}));
  const fresh=times.data?.options,slots=times.data?.slots??[];
  const price=fresh?Math.round(fresh.rate*minutes/60):null;
  const [needsCheck,setNeedsCheck]=useState(false);
  const attemptBase=useRef<Offer>(null);
  const send=useMutation(async()=>{
    attemptBase.current=snapshot.offer;
    try {
      refresh(await api.chatAppointment!(id,{action:'propose',revision:snapshot.offer?.revision??0,subject,minutes,format:kind,start,price}));
    } catch(error){
      if(deniedError(error)){reloadSnapshot();throw error;}
      const mustCheck=uncertain(error);
      if(mustCheck||(error instanceof ApiError&&error.code==='offer_changed')){
        const actual=await api.chatAppointment!(id).catch(()=>null);
        if(actual&&!sameOffer(attemptBase.current,actual.offer)){refresh(actual);return;}
        if(actual)updateDraft(actual);
        else if(mustCheck){setNeedsCheck(true);throw error;}
      }
      if(error instanceof ApiError&&error.code==='slot_taken')setStart('');
      times.reload();
      throw error;
    }
  });
  const verify=useMutation(async()=>{
    const actual=await api.chatAppointment!(id);
    if(!sameOffer(attemptBase.current,actual.offer)){refresh(actual);return;}
    updateDraft(actual);setNeedsCheck(false);send.reset();times.reload();
  });
  const locked=send.pending||needsCheck||verify.pending;
  return <div className="trk-form">
    <fieldset className="trk-fieldset trk-form" disabled={locked}>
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
      {times.error?<Note tone="bad" action={<Button variant="line" size="s" onClick={times.reload}>Ещё раз загрузить время</Button>}>Не удалось загрузить свободное время.</Note>:times.loading?
        <SlotPicker slots={[]} value={null} onChange={()=>{}} loading/>:slots.length>0?
        <SlotPicker key={minutes+':'+week} slots={slots.map(value=>({start:value,available:true}))} value={start||null}
          onChange={setStart} onDayChange={()=>setStart('')} timezoneInToolbar showTimezone={false}/>:
        <p>На этой неделе нет свободных окон. Выберите другую неделю или договоритесь в сообщениях.</p>}
    </section>
    {price!==null&&!times.loading&&!times.error&&<p>{priceLabel(price,minutes)}</p>}
    </fieldset>
    {needsCheck?<Note tone="bad" action={<Button variant="line" size="s" loading={verify.pending} onClick={()=>void verify.run()}>Проверить отправку</Button>}>Не удалось подтвердить отправку. {verify.error?'Повторите проверку.':'Выбранное время сохранено.'}</Note>:<Button block loading={send.pending} disabled={snapshotRefreshing||times.loading||!!times.error||!subject||!start||!slots.includes(start)||!fresh?.formats.includes(kind)||!fresh.subjects.includes(subject)||price===null} onClick={()=>void send.run()}>Отправить предложение</Button>}
    {!needsCheck&&send.error&&<FormError error={send.error}/>}
  </div>;
}

export function Appointment({id,role,latest}:{id:string;role:'student'|'tutor';latest?:string}){
  const [open,setOpen]=useState(false),[editing,setEditing]=useState(false);
  const [editBase,setEditBase]=useState<Offer|undefined>();
  const [answerBase,setAnswerBase]=useState<Offer>(null);
  // A new chat event invalidates the snapshot; opening an existing thread does not itself send or reserve anything.
  // Keep the editor mounted during a chat refresh. A different offer
  // revision deliberately remounts it; unrelated text messages do not.
  const state=useQuery('chat-time-'+id,()=>api.chatAppointment!(id));
  const previousLatest=useRef(latest),reload=state.reload;
  useEffect(()=>{
    if(previousLatest.current!==latest){previousLatest.current=latest;reload();}
  },[latest,reload]);
  const row=state.data?.offer,setup=state.data?.options;
  // When the peer sends a different offer (or answers the previous one),
  // stop editing the stale version, even if it arrived while checking.
  const editingCurrent=editing&&(editBase===undefined?!row:sameOffer(editBase,row));
  const answerCheckRequired=answerBase!==null&&sameOffer(answerBase,row);
  const updateSnapshot=(updated:AppointmentSnapshot)=>{state.setData(updated);reload();};
  const adopt=(updated:AppointmentSnapshot)=>{updateSnapshot(updated);setEditing(false);setAnswerBase(null);};
  const action=useMutation(async(verb:'accept'|'decline')=>{
    if(!row)return;
    try{adopt(await api.chatAppointment!(id,{action:verb,revision:row.revision}));}
    catch(error){
      if(deniedError(error)){reload();throw error;}
      const mustCheck=uncertain(error);
      const actual=await api.chatAppointment!(id).catch(()=>null);
      if(actual&&!sameOffer(row,actual.offer)){adopt(actual);return;}
      if(actual)updateSnapshot(actual);
      else if(mustCheck){setAnswerBase(row);throw error;}
      else reload();
      throw error;
    }
  });
  const verifyAnswer=useMutation(async()=>{
    const actual=await api.chatAppointment!(id);
    adopt(actual);action.reset();
  });
  const can=!!setup?.subjects.length&&!!setup?.formats.length&&!!setup?.durations.length;
  const denied=state.status===401||state.status===403||state.status===404;
  const transientError=!!state.error&&!denied;
  const refreshing=state.loading||!!state.error;
  if(!open&&(denied||(!row&&!can&&!transientError)))return null;
  return <div className="tg-feedback">
    <Button size="s" variant="line" onClick={()=>{setOpen(true);setEditing(!row);setEditBase(row);setAnswerBase(null);action.reset();verifyAnswer.reset();reload();}}>{transientError?'Время занятия':row?.status==='pending'?'Предложение времени':row?.status==='accepted'?'Согласованное занятие':'Предложить время'}</Button>
    <Modal open={open} onClose={()=>setOpen(false)} title="Время занятия"><div className="trk-form">
      {denied?<Note tone="plain">Предложение времени недоступно.</Note>:transientError&&!answerCheckRequired&&<Note tone="bad" action={<Button variant="line" size="s" onClick={state.reload}>Обновить предложение</Button>}>Не удалось загрузить предложение времени.</Note>}
      {!denied&&!state.data&&!state.error?<output>Загрузка…</output>:!denied&&state.data&&(!state.error||editingCurrent||answerCheckRequired)&&<>
        {row&&!editingCurrent&&<>
          <strong>{row.subject} · {bookingWhenLabel(row.start)} МСК</strong>
          <p>{format[row.format]} · {row.minutes} мин · {offerPriceLabel(row.price)}</p>
          {row.status==='pending'?<>
            {!answerCheckRequired&&<p>{row.mine?'Ждём ответа собеседника.':'Собеседник предлагает это время.'} До подтверждения время свободно.</p>}
            {!answerCheckRequired&&!row.mine&&can&&<Button disabled={refreshing||action.pending} onClick={()=>void action.run('accept')}>Подтвердить время</Button>}
            {!answerCheckRequired&&!row.mine&&<Button variant="line" disabled={refreshing||action.pending} onClick={()=>void action.run('decline')}>Отказаться</Button>}
          </>:row.status==='accepted'&&row.lesson?<Button to={(role==='tutor'?'/tutor/lessons/':'/me/lessons/')+row.lesson}>Открыть занятие</Button>:<p>Предложение отклонено.</p>}
          {can&&!answerCheckRequired&&<Button variant="line" disabled={refreshing||action.pending} onClick={()=>{setEditBase(row);setEditing(true);action.reset();}}>Предложить другое время</Button>}
        </>}
        {can&&(!row||editingCurrent)&&<PickTime key={id+':'+(row?.revision??0)} id={id} snapshot={state.data} snapshotRefreshing={refreshing} updateDraft={updateSnapshot} reloadSnapshot={reload}
          refresh={updated=>{adopt(updated);action.reset();}}/>}
        {!can&&<p>Новый вариант времени сейчас недоступен. Можно договориться в переписке.</p>}
        {answerCheckRequired?<Note tone="bad" action={<Button variant="line" size="s" loading={verifyAnswer.pending} onClick={()=>void verifyAnswer.run()}>Проверить ответ</Button>}>Не удалось подтвердить ответ. {verifyAnswer.error?'Повторите проверку.':'Проверим текущее состояние предложения.'}</Note>:!answerBase&&action.error&&<FormError error={action.error}/>}
      </>}
    </div></Modal>
  </div>;
}
