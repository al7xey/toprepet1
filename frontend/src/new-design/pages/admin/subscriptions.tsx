import {useState} from 'react';
import {api} from '../../api';
import {useMutation,useQuery} from '../../api/hooks';
import {AppLayout} from '../../layout/layouts';
import {moscowDateTime} from '../../lib/format';
import {Button,Card,EmptyState,ErrorState,FormError,PageHeader,SelectField,TextArea,TextField} from '../../ui';
import './subscriptions.css';

const kind={bonus:'Бонусные дни',correction:'Исправление срока',refund:'Тестовый возврат'};
const states={pending:'Ожидает подтверждения',confirmed:'Подтверждён',cancelled:'Отменён',refunded:'Возвращён'};
const when=(value:string|null)=>{
  if(value===null)return 'Нет срока';
  const date=new Date(value);
  return Number.isFinite(date.getTime()) ? <time dateTime={value}>{moscowDateTime.format(date)} МСК</time> : 'Дата неизвестна';
};
function Review({id}:{id:string}){
  const q=useQuery('support-'+id,()=>api.previewSupport!(id));
  const [action,setAction]=useState<keyof typeof kind>('bonus'),[days,setDays]=useState('1'),[reason,setReason]=useState('');
  const [approval,setApproval]=useState<{action:keyof typeof kind;days:number;reason:string;key:string;revision:number}|null>(null);
  const mutate=useMutation(async()=>{
    if(!approval)return;
    q.setData(await api.previewSupport!(id,{...approval,acknowledge:true}));setApproval(null);setReason('');
  });
  if(q.error)return q.status===404?
    <Card><div className="trk-form"><FormError error="Заказ не найден. Проверьте номер и попробуйте снова."/><Button variant="line" onClick={q.reload}>Повторить загрузку</Button></div></Card>:
    <Card><FormError error="Не удалось загрузить заказ. Попробуйте ещё раз."/><Button variant="line" onClick={q.reload}>Повторить загрузку</Button></Card>;
  if(q.loading||!q.data)return <output>Загрузка заказа…</output>;
  const {order,until,canEdit,audit,revision}=q.data,n=Number(days);
  const valid=reason.trim().length>=4&&(action==='refund'||(Number.isInteger(n)&&n!==0&&Math.abs(n)<=30&&(action!=='bonus'||n>0)));
  return <Card><div className="trk-form"><h2 className="trk-cardtitle">{order.product==='plus'?'Plus':'Pro'} · {order.amount} ₽</h2>
    <p>{states[order.status]} · Тестовый заказ</p><p>Текущий срок: {when(until)}</p>
    {!canEdit&&<p>Только просмотр</p>}
    {canEdit&&order.status==='confirmed'&&(approval?<div className="trk-form">
      <strong>{kind[approval.action]}{approval.days?' · '+approval.days+' дн.':''}</strong><p>Причина: {approval.reason}</p>
      <p>Изменится только срок тестового сервиса. Деньги не переводятся.</p>
      <Button disabled={mutate.pending} onClick={()=>void mutate.run()}>Подтвердить изменение</Button>
      <Button variant="line" disabled={mutate.pending} onClick={()=>{setApproval(null);mutate.reset();q.reload();}}>Вернуться к заказу</Button>
    </div>:<div className="trk-form">
      <SelectField label="Действие" value={action} onChange={e=>setAction(e.target.value as keyof typeof kind)}
        options={Object.entries(kind).map(([value,label])=>({value,label}))}/>
      {action!=='refund'&&<TextField label="Количество дней" type="number" min={action==='bonus'?1:-30} max={30} value={days} onChange={e=>setDays(e.target.value)}/>}
      <TextArea label="Причина изменения" maxLength={240} value={reason} onChange={e=>setReason(e.target.value)}/>
      <Button disabled={!valid} onClick={()=>setApproval({action,days:action==='refund'?0:n,reason:reason.trim(),key:crypto.randomUUID(),revision})}>Проверить изменение</Button>
    </div>)}
    {mutate.error&&<FormError error={mutate.error}/>}
    <h2 className="trk-cardtitle">Журнал поддержки</h2>
    {audit.length?<ol>{audit.map((item,i)=><li key={i}>{kind[item.action]} · {when(item.at)}. {item.reason}. Срок: {when(item.before)} → {when(item.after)}.</li>)}</ol>:<p>Изменений поддержки ещё не было.</p>}
  </div></Card>;
}
export default function SubscriptionsPage(){
  const granted=useQuery(api.previewSupportAccess?'support-access':null,()=>api.previewSupportAccess!());
  const [draft,setDraft]=useState(''),[ref,setRef]=useState('');
  const valid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(draft.trim());
  return <AppLayout role="admin" narrow><PageHeader className="admin-workspace-heading" title="Поддержка подписок" back={{to:"/admin/metrics",label:"К метрикам"}}/>
    {granted.data&&!granted.error?<div className="trk-form trk-subscription-support">
      <form className="trk-form" onSubmit={e=>{e.preventDefault();if(valid)setRef(draft.trim());}}>
        <TextField label="Номер тестового заказа" value={draft} autoComplete="off" autoCapitalize="off" spellCheck={false}
          error={draft.trim()&&!valid?'Введите полный номер заказа в формате UUID.':undefined}
          onChange={e=>{setDraft(e.target.value);setRef('');}}/>
        <Button type="submit" disabled={!valid}>Найти заказ</Button>
      </form>{ref&&<Review key={ref} id={ref}/>}
    </div>:granted.loading?<output>Проверяем доступ…</output>:granted.status===403?
      <EmptyState icon="lock" title="Управление подписками недоступно." text="У вашей учетной записи нет права поддержки подписок."/>:
      !api.previewSupportAccess?<EmptyState icon="info" title="Поддержка доступна на сервере" text="В демоверсии нет тестовых заказов. Просмотр и изменение сроков подписки здесь недоступны."/>:
      granted.status===404?<EmptyState icon="info" title="На этом сервере поддержка подписок не подключена."/>:
      <ErrorState text="Не удалось проверить доступ к заказам. Попробуйте еще раз." onRetry={granted.reload}/>}
  </AppLayout>;
}
