import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { PreviewOrder } from '../../api/types';
import '../../ux-account-surfaces.css';
import { Button, Checkbox, FormError } from '../../ui';
import {DisclosureSummary} from '../../ui/disclosure';

export function PreviewCheckout({ product, price, onConfirmed, salesOpen=true, eligibleForNewOrder=true, hasAccess=false, orderId, onOpened, primaryAction=false, readOnly=false, zone='UTC' }: {
  product: 'plus' | 'pro'; price: number; onConfirmed: () => void; salesOpen?:boolean; eligibleForNewOrder?:boolean; hasAccess?:boolean; orderId?:string; primaryAction?:boolean; readOnly?:boolean;zone?:string; onOpened?:(id:string)=>void;
}) {
  const order = useQuery('local-checkout-' + product + (orderId??''), () => api.previewOrder!(product, undefined, orderId));
  const [reviewRefund, setReviewRefund] = useState(false);
  const canonical=!!(primaryAction&&onOpened&&!orderId);
  // A new checkout is not a view of the last completed purchase. Reopen
  // a pending order by its exact URL, including after a lost open response.
  const resume=useRef<string|null>(null);
  useEffect(()=>{
    if(!canonical||order.loading||order.error||order.data?.status!=='pending'||order.data.product!==product||resume.current===order.data.id)return;
    resume.current=order.data.id;
    onOpened?.(order.data.id);
  },[canonical,order.loading,order.error,order.data,onOpened,product]);

  const key = useRef<string | null>(null);
  const change = useMutation(async (action: string) => {
    if (action === 'open') key.current ??= crypto.randomUUID();
    const data = await api.previewOrder!(product, {
      action, key: key.current, order: order.data?.id, amount: action==='open' ? price : order.data?.amount ?? price, currency: 'RUB', ...(action === 'refund' ? { acknowledge: true } : {}),
    });
    if (!data || data.product!==product || (action!=='open'&&data.id!==order.data?.id)) throw new Error('Не удалось получить нужный заказ');
    order.setData(data);
    if (action === 'open') {resume.current=data.id;onOpened?.(data.id); }
    if (data.status !== 'pending') key.current = null;
    if (action === 'refund') setReviewRefund(false);
    if ((action === 'confirm' && data.status === 'confirmed') || data.status === 'refunded') onConfirmed();
  });
  if ([401,403,404].includes(order.status??0)) return <output>{orderId?'Этот заказ недоступен. Проверьте ссылку или откройте свою историю заказов.':'Тестовое оформление пока недоступно.'}</output>;
  if (order.error) return <div className="trk-form"><p role="alert">Не удалось загрузить тестовый заказ.</p><Button variant="line" onClick={order.reload}>Повторить загрузку заказа</Button></div>;
  if (order.loading && !order.data) return <output>Загружаем тестовый заказ…</output>;
  if(!order.loading&&(order.data&&order.data.product!==product||orderId&&(!order.data||order.data.id!==orderId)))return <output>Этот заказ недоступен. Проверьте ссылку или откройте свою историю заказов.</output>;
  if(canonical&&order.data?.status==='pending')return <output>Открываем незавершенный заказ…</output>;
  const current: PreviewOrder | null | undefined = canonical?null:order.data;
  const act = (action: string) => () => void change.run(action);
  // Reconcile an uncertain outcome with a read before attempting another mutation.
  const locked=readOnly||change.pending||order.loading||!!change.error;
  const createdLabel=primaryAction?'Создать заказ':'Тестовая покупка';
  return <section className="trk-form p-access-checkout" aria-label="Заказ на тестовом стенде">
    {order.loading&&<output>Проверяем актуальный статус заказа…</output>}
    {!current && !orderId && salesOpen && eligibleForNewOrder && <p className="p-checkout-terms">Доступ на 30 дней. Сначала создается заказ, затем вы отдельно подтверждаете его. Реальных списаний нет.</p>}
    {current&&<p className="p-access-price">Стоимость заказа: <strong>{current.amount} ₽</strong></p>}
    {current?.status === 'pending' && <>
      <output className="p-access-status"><strong>Заказ ожидает подтверждения.</strong> Доступ пока не изменился.</output>
      <p className="sm muted">Это разовый тестовый заказ, без автопродления.</p>
      <div className="trk-actions"><Button disabled={locked} onClick={act('confirm')}>Подтвердить тестовую покупку</Button>
        <Button variant="line" disabled={locked} onClick={act('cancel')}>Отменить заказ</Button></div>
    </>}
    {current?.status === 'refunded' && <output>Тестовый возврат выполнен. Неиспользованный срок этого заказа снят.</output>}
    {current?.status === 'confirmed' && <output className="p-access-status"><strong>Тестовый заказ подтверждён</strong></output>}
    {current?.status==='confirmed'&&primaryAction&&!hasAccess&&!readOnly&&<p>Этот заказ подтвержден, но действующий доступ сейчас отсутствует.</p>}
    {current?.status==='confirmed'&&hasAccess&&<Button to={product==='plus'?'/me/practice':'/tutor/requests'}>{product==='plus'?'Перейти к практике':'Перейти к заявкам'}</Button>}
    {(current?.status === 'confirmed' || current?.status === 'refunded') && <>
      {current.status==='confirmed'&&current.until&&<p>При оформлении срок был указан до <time dateTime={current.until}>{formatOrderDate(current.until,zone)}</time>.</p>}
      <section className="p-access-receipt-group" aria-label="Чек заказа">
      {current.receiptStatus === 'failed' && <p>Тестовый чек не доставлен. Повтор не продлевает срок и не создаёт покупку.</p>}
      {current.receiptStatus === 'delivered' ? <output className="p-access-receipt">Тестовый чек доставлен <span>№ {current.receipt}</span></output> :
        <div className="trk-actions"><Button variant="line" disabled={locked} onClick={act('receipt-retry')}>{current.receiptStatus === 'failed' ? 'Повторить доставку чека' : 'Доставить тестовый чек'}</Button>
          {current.receiptStatus === 'pending' && <Button variant="line" disabled={locked} onClick={act('receipt-failure')}>Проверить сбой доставки</Button>}</div>}
      </section>
    </>}
    {current?.status === 'confirmed' && !readOnly && (reviewRefund ? <>
      <p>Отозвать оставшийся срок только этого тестового заказа? Уроки и переписка не изменятся. Деньги не переводятся.</p>
      <div className="trk-actions"><Button variant="danger" disabled={locked} onClick={act('refund')}>Подтвердить тестовый возврат</Button>
        <Button variant="line" disabled={locked} onClick={()=>setReviewRefund(false)}>Оставить доступ</Button></div>
    </> : <Button variant="line" disabled={locked} onClick={()=>setReviewRefund(true)}>Проверить тестовый возврат</Button>)}
    {current?.status === 'cancelled' && <output>Тестовый заказ отменён. Доступ не изменился.</output>}
    {!salesOpen && !readOnly && <p>{current?.status==='pending'?'Новые покупки приостановлены. Этот заказ можно завершить или отменить.':'Новые покупки приостановлены. Выданный доступ сохраняется.'}</p>}
    {salesOpen && eligibleForNewOrder && !orderId && current?.status !== 'pending' && (!current || current.status !== 'confirmed' || current.receiptStatus === 'delivered' || !!onOpened) &&
      <Button variant={primaryAction ? undefined : 'line'} disabled={locked} onClick={act('open')}>{createdLabel} · {price} ₽</Button>}
    {orderId&&current&&<details className="account-order-reference"><DisclosureSummary>Номер тестового заказа</DisclosureSummary><code>{current.id}</code></details>}
    {api.previewNoticePreference && !readOnly && <PeriodNoticePreference product={product} />}
    {change.error && <div className="trk-form"><FormError error={change.error} />
      <Button variant="line" disabled={order.loading||change.pending} onClick={()=>{change.reset();order.reload();onConfirmed();}}>Проверить статус заказа</Button>
    </div>}
  </section>;
}

function formatOrderDate(value:string,zone:string) {
  const d=new Date(value);
  if(!Number.isFinite(d.getTime()))return 'Дата уточняется';
  try{return new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:zone}).format(d);}
  catch{return d.toLocaleDateString('ru-RU',{dateStyle:'long',timeZone:'UTC'});}
}
function PeriodNoticePreference({product}:{product:'pro'|'plus'}) {
  const option=useQuery('preview-notice-'+product,()=>api.previewNoticePreference!(product));
  const [pendingChoice,setPendingChoice]=useState<boolean|null>(null);
  const save=useMutation(async(allowed:boolean)=>option.setData(await api.previewNoticePreference!(product,allowed)));
  const choose=(allowed:boolean)=>{
    setPendingChoice(allowed);
    void save.run(allowed).finally(()=>setPendingChoice(null));
  };
  if(option.error) return <div className="account-reminder-choice"><p role="alert">Не удалось узнать, включено ли напоминание.</p>
    <Button variant="line" onClick={option.reload}>Загрузить настройку напоминания</Button></div>;
  if(option.loading && !option.data) return <output>Проверяем настройку напоминания…</output>;
  if(!option.data) return null;
  return <div className="account-reminder-choice">
    <Checkbox checked={pendingChoice??option.data?.emailAllowed??false} disabled={option.loading||save.pending||!!save.error}
      onChange={choose}>Макет письма за три дня до окончания</Checkbox>
    <p className="sm muted">Только на тестовом стенде, без отправки на почту.</p>
    {save.error&&<><FormError error={save.error}/><p>Показано последнее подтвержденное состояние. Проверьте актуальную настройку.</p><Button variant="line" disabled={option.loading} onClick={()=>{save.reset();option.reload();}}>Проверить настройку</Button></>}
  </div>;
}
