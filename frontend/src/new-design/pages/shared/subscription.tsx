import {allFree,plusBenefits,previewPrice,proBenefits,studentFreeBenefits,tutorFreeBenefits} from '../../lib/product-terms';
import {useEffect,useRef,useState} from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { RequireRole, useSession } from '../../api/session';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, FormError, Icon, PageHeader } from '../../ui';
import { PreviewCheckout } from './preview-checkout';
import {PlanHeadline} from './plan-headline';
import {readSubscriptionTerms, type Product} from '../../lib/subscription-terms';
import './subscription-access.css';

type Mode = 'account'|'checkout';
const name = {plus:'Plus',pro:'Pro'};

const statuses = {pending:'Ожидает подтверждения',confirmed:'Подтверждён',cancelled:'Отменён',refunded:'Возврат выполнен'};
const receiptText=(order:{status:string;receiptStatus?:string})=>order.status==='confirmed'||order.status==='refunded'?
  order.receiptStatus==='delivered'?'Чек доставлен':order.receiptStatus==='failed'?'Чек требует повтора':'Чек ожидает доставки':null;
// The account's configured zone, not the browser/device zone, determines
// the displayed instant in billing and history.
function date(value:string,zone:string,withClock=true) {
  const instant=new Date(value);
  if(!Number.isFinite(instant.getTime()))return 'Дата уточняется';
  const options:Intl.DateTimeFormatOptions=withClock?{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}:{dateStyle:'long'};
  const render=(timeZone:string)=>new Intl.DateTimeFormat('ru-RU',{...options,timeZone}).format(instant);
  try {return render(zone);} catch {return render('UTC');}
}
const orderPath = (id:string,product:Product,contextQuery='')=>'/checkout/'+encodeURIComponent(id)+'?product='+product+contextQuery;
const pageQuery = (page:number) => page>1 ? '&historyPage='+page : '';
const accountPath = (product:Product,contextQuery:string,page:number) => '/account/subscription?product='+product+contextQuery+pageQuery(page)+(page>1?'#order-history':'');
const readPage = (value:string|null) => {
  const page=Number(value);
  return Number.isInteger(page)&&page>=1&&page<=100000?page:1;
};

function PlanIdentity({product,price}:{product:Product;price:number}) {
  return <div className="p-plan-identity"><PlanHeadline product={product} role={product==='plus'?'student':'tutor'} price={price}><span className="p-plan-audience">{product==='plus'?'Ученику':'Репетитору'}</span></PlanHeadline></div>;
}
function Benefits({product}:{product:Product}) {
  const paid=product==='plus'?plusBenefits:proBenefits;
  const free=product==='plus'?studentFreeBenefits:tutorFreeBenefits;
  const list=(items:readonly string[],label:string)=><ul className="p-access-benefits plan-feature-list" aria-label={label}>{items.map(b=><li key={b}><span className="plan-feature-check"><Icon name="check" size={14}/></span><span>{b}</span></li>)}</ul>;
  return <div className="p-access-feature-groups">{list([...paid,allFree],'Возможности '+name[product])}
    <section aria-label="Включенные бесплатные возможности"><h3>Включено также</h3>{list(free,'Возможности Free')}</section>
  </div>;
}
function History({product,contextQuery,page,setPage}:{product:Product;contextQuery:string;page:number;setPage:(page:number)=>void}){
  const {user}=useSession();
  const zone=user?.timezone||'UTC';
  const history=useQuery('history-'+product+page,()=>api.previewHistory!(product,page));
  const historyIsCurrent=!history.loading&&!history.error;
  return <section id="order-history" className="p-access-history" aria-label="История заказов"><h2 className="trk-cardtitle" tabIndex={-1}>История заказов</h2>
    {page>1&&<p className="sm muted">Страница {page}</p>}
    {history.error ? [401,403,404].includes(history.status??0) ? <p>История заказов сейчас недоступна. Состояние заказа не подтверждено.</p> :
      <div className="trk-form"><p role="alert">Не удалось загрузить историю заказов.</p><Button variant="line" disabled={history.loading} onClick={history.reload}>Загрузить историю ещё раз</Button></div> :
      !historyIsCurrent||!history.data ? <output>Загружаем заказы…</output> : <>
        {!history.data.items.length ? page>1 ? <>
          <p>На этой странице заказов нет.</p>
          <div className="p-history-paging"><Button variant="line" onClick={()=>setPage(page-1)}>Предыдущие заказы</Button>{page>2&&<Button variant="line" onClick={()=>setPage(1)}>К началу истории</Button>}</div>
        </> : <div><p>Заказов пока нет.</p><p className="sm muted">Здесь появятся заказы {name[product]} и их чеки. Оплата уроков в эту историю не входит.</p></div> : <>
          <ul className="p-access-orders">{history.data.items.map(order=><li key={order.id}>
            <Button className="p-access-order" variant="line" to={orderPath(order.id,product,contextQuery+pageQuery(page))}
              aria-label={[date(order.createdAt,zone),order.amount+' ₽',statuses[order.status],receiptText(order)].filter(Boolean).join(' · ')}>
              <span className="p-access-order-status">{statuses[order.status]}</span>
              {receiptText(order)&&<span className="sm muted">{receiptText(order)}</span>}
              <span className="p-access-order-meta"><time dateTime={order.createdAt}>{date(order.createdAt,zone)}</time><strong>{order.amount} ₽</strong></span>
            </Button>
          </li>)}</ul>
          {page>1 && <Button variant="line" onClick={()=>setPage(page-1)}>Предыдущие заказы</Button>}
        </>}
        {history.data.hasNext && page<100000 && <Button variant="line" onClick={()=>setPage(page+1)}>Следующие заказы</Button>}
      </>}
  </section>;
}

function Panel({product, mode, id,contextQuery,historyPage,setHistoryPage}:{product:Product;mode:Mode;id?:string;contextQuery:string;historyPage:number;setHistoryPage:(page:number)=>void}){
  const nav=useNavigate();
  const {user}=useSession();
  const zone=user?.timezone||'UTC';
  const state=useQuery('subscriptions-'+product,()=>readSubscriptionTerms(product));
  // Independent GET: a pending order can be resumed even if a terms refresh
  // is unavailable. Neither reading an offer nor history can create an order.
  const resume=useQuery(mode==='account'&&api.previewOrder?'subscription-resume-'+product:null,
    ()=>api.previewOrder!(product));
  const [now,setNow]=useState(Date.now);
  const lastRead=useRef(false);
  const pendingRef=useRef(false);
  const trial=useMutation(async()=>{
    if(!state.data)return;
    if(product==='pro') await api.changePro!('trial',state.data.revision,state.data.price); else await api.practice!({action:'trial',revision:state.data.revision});
    state.reload();
  });
  useEffect(()=>{lastRead.current=state.loading;pendingRef.current=trial.pending;},[state.loading,trial.pending]);
  const reloadTerms=state.reload,reloadResume=resume.reload;
  // Refresh only while visible, including the moment an active window expires.
  useEffect(()=>{
    const update=()=>{
      if(document.visibilityState!=='visible')return;
      setNow(Date.now());
      if(!lastRead.current&&!pendingRef.current){reloadTerms();reloadResume();}
    };
    const timer=window.setInterval(update,60_000);
    document.addEventListener('visibilitychange',update);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',update);};
  },[reloadTerms,reloadResume]);
  const data=state.data;
  const denied=state.error&&(state.status===401||state.status===403);
  const hasTerms=!!data&&!state.error;
  const fresh=hasTerms&&!state.loading;
  const paid=!!(fresh&&data?.paid&&Date.parse(data.paid)>now);
  const trialActive=!!(fresh&&data?.trial&&Date.parse(data.trial)>now);
  const trialAvailable=!!(fresh&&data?.permitted&&data.sales&&!paid&&!data.trial&&
    (product==='pro'?api.changePro:api.practice));
  const ordersAvailable=mode==='account'&&api.previewHistory&&!denied;
  const historyCard=ordersAvailable?<Card><History product={product} contextQuery={contextQuery} page={historyPage} setPage={setHistoryPage}/></Card>:null;
  const pendingOrder=resume.data?.status==='pending'&&resume.data.product===product&&!resume.error&&!resume.loading?resume.data:null;
  const gotoHistory=()=>{
    const section=document.getElementById('order-history');
    if(!section)return;
    section.querySelector('h2')?.focus({preventScroll:true});
    section.scrollIntoView({block:'start'});
  };
  const topHistory=ordersAvailable&&<Button variant="line" onClick={gotoHistory}>К заказам и чекам</Button>;
  const returnToAccount=<Button variant="line" to={accountPath(product,contextQuery,id?historyPage:1)}>Доступ и история заказов</Button>;
  if(denied)return <Card><h2 className="trk-cardtitle">Доступ к подписке закрыт</h2><Button variant="line" to="/pricing">Посмотреть тарифы</Button></Card>;
  // An old order has a distinct read endpoint. If current terms fail it is
  // still useful to read the exact receipt/status; do not allow writes.
  if(mode==='checkout'&&id&&api.previewOrder&&!state.loading&&!hasTerms)return <div className="trk-form p-access-panel">
    <Card className="p-plan-live"><h2 className="trk-cardtitle">Тестовый заказ {name[product]}</h2>
      <output>Условия доступа сейчас не подтверждены. Можно посмотреть заказ, но не изменить его.</output>
      <Button variant="line" onClick={state.reload}>Загрузить условия ещё раз</Button>
      <PreviewCheckout primaryAction product={product} price={previewPrice[product]} orderId={id} onConfirmed={state.reload} salesOpen={false} eligibleForNewOrder={false} readOnly zone={zone}/>
    </Card>{returnToAccount}</div>;
  if(state.error&&state.status!==404)return <div className="trk-form p-access-panel">
    <Card><div role="alert"><h2 className="trk-cardtitle">Не удалось загрузить условия</h2></div>
      <Button variant="line" onClick={state.reload}>Загрузить условия ещё раз</Button>{topHistory}
    </Card>{historyCard}{mode==='checkout'&&returnToAccount}</div>;
  if(state.loading&&!data)return <div className="trk-form p-access-panel"><Card><output>Загружаем условия…</output>{topHistory}</Card>{historyCard}</div>;
  if(!hasTerms&&id&&mode==='checkout')return <Card>
    <h2 className="trk-cardtitle">Не удалось открыть этот заказ</h2>
    <p>На этой версии сервиса история заказов недоступна. Статус оплаты по ссылке подтвердить нельзя.</p>{returnToAccount}
  </Card>;
  if(!hasTerms)return <div className="trk-form p-access-panel"><Card className={'p-access-offer plan-surface plan-surface--paid-dark plan-surface--'+product}>
    <PlanIdentity product={product} price={previewPrice[product]}/>
    <h2 className="trk-cardtitle">Платный доступ пока не запущен</h2>
    <p>Подключить {name[product]} здесь пока нельзя. Бесплатные возможности остаются доступны. Карта не нужна, списаний нет.</p>
    <div className="p-access-offer-actions"><Button to={product==='plus'?'/teachers':'/tutor/requests'}>{product==='plus'?'Найти репетитора':'Посмотреть заявки'}</Button>
    <Button variant="line" to={'/pricing/#pricing-'+(product==='plus'?'student':'tutor')}>Бесплатные возможности</Button></div>{topHistory}
    <details className="p-access-details" open><summary><span>Что входит в {name[product]}</span><Icon name="down" size={18}/></summary><Benefits product={product}/></details>
  </Card>{historyCard}{mode==='checkout'&&returnToAccount}</div>;
  if(!data)return null;
  const checking=state.loading||trial.pending||!!trial.error;
  const checkoutPath='/checkout?product='+product+contextQuery;
  return <div className="trk-form p-access-panel"><Card className={mode==='account'?'p-plan-live plan-surface plan-surface--paid-dark plan-surface--'+product:'p-plan-live'}><h2 className="trk-cardtitle">{mode==='account'?<PlanHeadline product={product} role={product==='plus'?'student':'tutor'} price={data.price}/>:id ? 'Тестовый заказ '+name[product] : name[product]+' · '+data.price+' ₽ за 30 дней'}</h2>
    {mode==='account'&&<p className="p-access-lead">{product==='plus'?'Личный план подготовки и тренировки по темам.':'Откликайтесь на заявки учеников со своей ценой.'}</p>}
    {state.loading&&<output>Проверяем актуальный доступ…</output>}
    {!id&&paid && <p>Оплаченный доступ до {date(data.paid!,zone)}</p>}
    {!id&&trialActive && <p>{paid?'Пробный доступ возобновится после оплаченного периода, до ':'Пробный доступ до '}{date(data.trial!,zone)}</p>}
    {mode==='account'&&fresh&&!paid&&!trialActive&&<p>Сейчас действует бесплатный уровень.</p>}
    {mode==='account'&&fresh&&!paid&&!trialActive&&data.trial&&<p>Пробный период закончился {date(data.trial,zone)}. Автоматического списания нет.</p>}
    {mode==='account'&&(paid||trialActive)&&<Button to={product==='plus'?'/me/practice':'/tutor/requests'}>{product==='plus'?'Открыть план':'Открыть заявки'}</Button>}
    {!data.permitted&&!id&&fresh&&<><p>Для нового заказа Pro нужна одобренная анкета.</p><Button variant="line" to="/tutor/profile">Моя анкета</Button></>}
    {mode==='account'&&<>
      <p className="sm muted">Тестовый доступ без списаний, карты и автопродления. За уроки платят преподавателю напрямую.</p>
      {pendingOrder&&<div className="p-access-pending-order"><p>У вас есть незавершенный тестовый заказ на {pendingOrder.amount} ₽.</p><Button to={checking?undefined:orderPath(pendingOrder.id,product,contextQuery)} disabled={checking}>Продолжить оформление</Button></div>}
      {!pendingOrder&&data.sales&&data.permitted&&api.previewOrder&&<Button variant={paid||trialActive?'line':'primary'} to={checking?undefined:checkoutPath} disabled={checking}>{paid||trialActive?'Продлить ':'Оформить '}{name[product]}</Button>}
      {!data.sales&&fresh&&<p>Новые покупки приостановлены.</p>}
      {trialAvailable&&<><Button variant="line" disabled={checking} onClick={()=>void trial.run()}>Попробовать 30 дней</Button><p className="sm muted">Пробный период начинается только после вашего нажатия.</p></>}
      {trial.pending&&<output>Проверяем подключение пробного периода…</output>}
      {trial.error&&<><FormError error={trial.error}/><p>Сначала проверьте статус. Действие не повторится автоматически.</p><Button variant="line" disabled={state.loading} onClick={()=>{trial.reset();state.reload();}}>Проверить статус</Button></>}
      {topHistory}
      <details className="p-access-details" open><summary><span>Что входит в {name[product]}</span><Icon name="down" size={18}/></summary><Benefits product={product}/></details>
    </>}
    {mode==='checkout'&&api.previewOrder&&<PreviewCheckout primaryAction key={id??product} product={product} price={data.price} orderId={id} onOpened={ref=>void nav(orderPath(ref,product,contextQuery),{replace:true})} salesOpen={data.sales} eligibleForNewOrder={data.permitted} hasAccess={paid||trialActive} onConfirmed={state.reload} readOnly={!fresh} zone={zone}/>}
  </Card>{historyCard}{mode==='checkout'&&returnToAccount}</div>
}

function PrivatePage({mode}:{mode:Mode}){
  const {user}=useSession();const [params,setParams]=useSearchParams();const {id}=useParams();
  const location=useLocation();
  const historyPage=readPage(params.get('historyPage'));
  const setHistoryPage=(page:number)=>{
    const next=new URLSearchParams(params);
    if(page>1)next.set('historyPage',String(page));else next.delete('historyPage');
    setParams(next,{state:{...location.state,scrollTo:'order-history'},preventScrollReset:true});
  };
  const role=user?.role==='tutor'?'tutor':'student', product=role==='tutor'?'pro':'plus';
  const requested=params.get('product')??product;
  const notifications=role==='tutor'?'/tutor/notifications':'/me/notifications';
  const fromNotifications=(location.state as {from?:string}|null)?.from===notifications||params.get('from')==='notifications';
  const returnToRequests=role==='tutor'&&requested==='pro'&&params.get('from')==='requests';
  const requestParams = new URLSearchParams();
  if(returnToRequests&&params.get('view')==='mine') requestParams.set('view','mine');
  if(returnToRequests&&params.get('digest')==='latest') requestParams.set('digest','latest');
  const requestQuery=requestParams.toString();
  const fromPricing=(location.state as {pricingOrigin?:string}|null)?.pricingOrigin===role||params.get('from')==='pricing';
  const source=params.get('from');
  const contextual=role==='student'?(source==='new-request'?{to:'/me/requests/new',label:'К заявке'}:
    source==='assistant'?{to:'/me/assistant',label:'К ИИ-помощнику'}:
    source==='assistant-chat'?{to:'/me/chats/assistant',label:'К ИИ-чату'}:undefined):
    source==='insights'?{to:'/tutor/profile/stats',label:'К статистике'}:undefined;
  const contextQuery=returnToRequests?'&from=requests'+(requestQuery?'&'+requestQuery:''):fromPricing?'&from=pricing':fromNotifications?'&from=notifications':contextual?'&from='+params.get('from'):'';

  return <AppLayout role={role} narrow><PageHeader title={mode==='checkout'?'Оформление доступа':'Подписка'} back={mode==='checkout'
    ? {to:accountPath(product,contextQuery,id?historyPage:1),label:'К подписке'}
    : fromPricing ? {to:'/pricing/#pricing-'+role,label:'К сравнению тарифов'} : fromNotifications ? {to:notifications,label:'К уведомлениям'} : returnToRequests ? {to:'/tutor/requests'+(requestQuery?'?'+requestQuery:''),label:'К заявкам'} : contextual??{to:role==='tutor'?'/tutor/account':'/me/account',label:'Назад в профиль'}}/>
    {requested!==product?<Card><p>{requested==='pro'?'Pro доступен в режиме преподавателя.':requested==='plus'?'Plus доступен в режиме ученика.':'Такого тарифа нет.'}</p>
      <Button variant="line" to={'/account/subscription?product='+product}>Мой тариф {name[product]}</Button>
      <Button variant="line" to={role==='tutor'?'/tutor/account':'/me/account'}>В свой профиль</Button></Card>:
      <Panel key={user?.id+product} product={product} mode={mode} id={id} contextQuery={contextQuery} historyPage={historyPage} setHistoryPage={setHistoryPage}/>}
  </AppLayout>;
}
export default function SubscriptionPage({mode}:{mode:Mode}){
  return <RequireRole role={['student','tutor']}><PrivatePage mode={mode}/></RequireRole>;
}
