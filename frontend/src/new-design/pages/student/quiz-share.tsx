import {useRef, useState} from 'react';
import {api} from '../../api';
import type {StudyHistoryItem} from '../../api/types';
import {useMutation,useQuery} from '../../api/hooks';
import {Button,Checkbox,FormError,Modal,OptionChips,SearchField,SelectField} from '../../ui';

export function quizSummary(r:StudyHistoryItem, includeScore:boolean, includeErrors:boolean) {
  const lines=['Тест: '+r.title+' ('+r.subject+').'];
  if(includeScore) lines.push('Результат: '+r.score+' из '+r.total+'.');
  if(includeErrors && r.wrongPositions!==null) lines.push(r.wrongPositions.length?'Ошибки в вопросах: '+r.wrongPositions.map(i=>i+1).join(', ')+'.':'Без ошибок.');
  return lines.join('\n');
}
type Recipient={id:string;name:string;chat?:string};

export function QuizShare({item,studentId,close}:{item:StudyHistoryItem;studentId:string;close:()=>void}){
  const [recipient,setRecipient]=useState<Recipient|null>(null),[search,setSearch]=useState(''),[query,setQuery]=useState('');
  const chats=useQuery('quiz-share-chats:'+studentId,()=>api.listConversations());
  const catalog=useQuery(query?'quiz-recipient:'+studentId+':'+query:null,()=>api.listTutors({query,limit:30}));
  const [score,setScore]=useState(true),[errors,setErrors]=useState(false),[confirm,setConfirm]=useState(false);
  const [sent,setSent]=useState<string|null>(null), key=useRef<{sig:string;id:string}|null>(null);
  const text=quizSummary(item,score,errors);
  const send=useMutation(async()=>{
    if(!recipient||!confirm||(!score&&!errors))throw new Error('Проверьте сведения и подтвердите отправку.');
    const owner=await api.me();
    if(owner?.id!==studentId||owner?.role!=='student')throw new Error('Профиль изменился. Откройте свой результат снова.');
    const sig=JSON.stringify([studentId,item.id,recipient.id,text]);
    if(key.current?.sig!==sig)key.current={sig,id:crypto.randomUUID()};
    const conversation=recipient.chat?await api.getConversation(recipient.chat):await api.openConversation(recipient.id);
    if(conversation.blocked||conversation.studentId!==studentId||conversation.tutorId!==recipient.id)throw new Error('Переписка с этим преподавателем недоступна.');
    await api.sendMessage(conversation.id,text,key.current.id);return conversation.id;
  },'Не удалось подтвердить отправку результата. Повторите после проверки связи.');
  const eligibleChats=chats.data?.filter(c=>!c.blocked&&c.studentId===studentId&&c.peerRole==='tutor')??[];
  const chatPlaceholder=chats.loading?'Загружаем переписки…':chats.error?'Переписки недоступны':eligibleChats.length?'Выберите преподавателя':'Пока нет переписок';
  return <Modal open title={sent?'Результат отправлен':confirm?'Проверить сообщение':'Поделиться результатом'} onClose={close} dismissible={!send.pending}>
    {sent?<><p>Сообщение отправлено: {recipient?.name}.</p><Button to={'/me/chats/'+sent}>Открыть переписку</Button></>:confirm?<><p>Получатель: <strong>{recipient?.name}</strong></p><p style={{whiteSpace:'pre-line'}}>{text}</p>
      <p className="muted sm">Будет отправлено только это сообщение, без других попыток и переписки с ИИ.</p><FormError error={send.error}/>
      <div className="trk-actions"><Button disabled={send.pending} onClick={async()=>{const chat=await send.run();if(chat)setSent(chat);}}>Отправить преподавателю</Button>
      <Button variant="line" disabled={send.pending} onClick={()=>setConfirm(false)}>Изменить</Button></div></>:<>
      <SelectField label="Из переписок" value={recipient?.chat??''} disabled={!eligibleChats.length}
        options={[{value:'',label:chatPlaceholder},...eligibleChats.map(c=>({value:c.id,label:c.peerName}))]}
        onChange={e=>{const c=eligibleChats.find(i=>i.id===e.target.value);setRecipient(c?{id:c.tutorId,name:c.peerName,chat:c.id}:null);setSearch('');setQuery('');}}/>
      {chats.error&&<Button variant="line" onClick={chats.reload}>Повторить загрузку переписок</Button>}
      <SearchField label="Или найти по имени" placeholder="Имя репетитора" value={search}
        onChange={value=>{setSearch(value);setQuery('');setRecipient(null);}}
        onSubmit={next=>{if(next.length<2||catalog.loading)return;if(next===query)catalog.reload();else setQuery(next);}}
        submitLabel="Найти" submitDisabled={search.trim().length<2||catalog.loading}/>
      {search.trim().length===1 && <p className="muted sm">Для поиска введите хотя бы два символа.</p>}
      {query&&<><FormError error={catalog.error}/>{catalog.loading?<output className="muted">Ищем преподавателей…</output>:!catalog.error&&(
        catalog.data?.items.length?<OptionChips options={catalog.data.items.map(t=>({value:t.id,label:t.name}))}
          value={recipient?.id??null} onChange={id=>{
            const tutor=catalog.data?.items.find(t=>t.id===id);
            if(tutor)setRecipient({id:tutor.id,name:tutor.name});
          }}/>:<p>Никого не найдено. Проверьте имя или выберите преподавателя из переписок.</p>
      )}</>}
      {recipient&&<p>Получатель: {recipient.name}</p>}
      <Checkbox checked={score} onChange={setScore}>Оценка</Checkbox>
      {item.wrongPositions!==null&&<Checkbox checked={errors} onChange={setErrors}>Номера вопросов с ошибками</Checkbox>}
      {!score&&!errors&&<p role="status" className="muted sm">Выберите, чем поделиться: оценкой или номерами вопросов.</p>}
      <Button block disabled={!recipient||(!score&&!errors)} onClick={()=>setConfirm(true)}>Проверить сообщение</Button>
    </>}
  </Modal>;
}
