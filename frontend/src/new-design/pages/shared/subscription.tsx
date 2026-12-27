import {allFree,plusBenefits,previewPrice,proBenefits,studentFreeBenefits,tutorFreeBenefits} from '../../lib/product-terms';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { RequireRole, useSession } from '../../api/session';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, Card, FormError, Icon, PageHeader } from '../../ui';
import { PreviewCheckout } from './preview-checkout';
import {PlanHeadline} from './plan-headline';
import './subscription-access.css';

type Product = 'plus'|'pro';
type Mode = 'account'|'checkout';
const name = {plus:'Plus',pro:'Pro'};

const statuses = {pending:'Ожидает подтверждения',confirmed:'Подтверждён',cancelled:'Отменён',refunded:'Возврат'};
const date = (value:string) => new Date(value).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const orderPath = (id:string,product:Product,contextQuery='')=>'/checkout/'+encodeURIComponent(id)+'?product='+product+contextQuery;
const pageQuery = (page:number) => page>1 ? '&historyPage='+page : '';
const accountPath = (product:Product,contextQuery:string,page:number) => '/account/subscription?product='+product+contextQuery+pageQuery(page)+(page>1?'#order-history':'');
const readPage = (value:string|null) => {
  const page=Number(value);
  return Number.isInteger(page)&&page>=1&&page<=100000?page:1;
};
type Details = {price:number;sales:boolean; permitted:boolean; revision:number; paid:string|null; trial:string|null};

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
async function terms(product:Product):Promise<Details|null> {
  if(product==='pro'){
    const {pro,published}=await api.getPlacement();
    return pro?{price:pro.price,sales:pro.salesOpen!==false,permitted:published,revision:pro.revision,paid:pro.paidUntil,trial:pro.trialUntil}:null;
  }
  const plan=await api.practice?.();
  return plan?{price:previewPrice.plus,sales:plan.salesOpen!==false,permitted:true,revision:plan.revision,paid:plan.paidEnd,trial:plan.trialEnd}:null;
}

function History({product,contextQuery,page,setPage}:{product:Product;contextQuery:string;page:number;setPage:(page:number)=>void}){
  const history=useQuery('history-'+product+page,()=>api.previewHistory!(product,page));
  return <section id="order-history" className="p-access-history" aria-label="История заказов"><h2 className="trk-cardtitle">История заказов</h2>
    {history.error ? [401,403,404].includes(history.status??0) ? <p>История заказов недоступна.</p> :
      <div className="trk-form"><p role="alert">Не удалось загрузить историю заказов.</p><Button variant="line" onClick={history.reload}>Загрузить историю ещё раз</Button></div> :
      !history.data ? <output>Загружаем заказы…</output> : <>
        {!history.data.items.length ? page>1 ? <>
          <p>На этой странице заказов нет.</p>
          <Button variant="line" onClick={()=>setPage(1)}>К началу истории</Button>
        </> : <div><p>Заказов пока нет.</p><p className="sm muted">Здесь появятся заказы {name[product]} и их чеки. Оплата уроков в эту историю не входит.</p></div> : <>
          <ul className="p-access-orders">{history.data.items.map(order=><li key={order.id}>
            <Button className="p-access-order" variant="line" to={orderPath(order.id,product,contextQuery+pageQuery(page))}
              aria-label={date(order.createdAt)+' · '+order.amount+' ₽ · '+statuses[order.status]}>
              <span className="p-access-order-status">{statuses[order.status]}</span>
              <span className="p-access-order-meta"><time dateTime={order.createdAt}>{date(order.createdAt)}</time><strong>{order.amount} ₽</strong></span>
            </Button>
          </li>)}</ul>
          {page>1 && <Button variant="line" onClick={()=>setPage(page-1)}>Предыдущие заказы</Button>}
        </>}
        {history.data.hasNext && <Button variant="line" onClick={()=>setPage(page+1)}>Следующие заказы</Button>}
      </>}
  </section>;
}

function Panel({product, mode, id,contextQuery,historyPage,setHistoryPage}:{product:Product;mode:Mode;id?:string;contextQuery:string;historyPage:number;setHistoryPage:(page:number)=>void}){
  const nav=useNavigate();
  const state=useQuery('subscriptions-'+product,()=>terms(product));
  const trial=useMutation(async()=>{
    if(!state.data)return;
    if(product==='pro') await api.changePro!('trial',state.data.revision,state.data.price); else await api.practice!({action:'trial',revision:state.data.revision});
    state.reload();
  });
  if(state.error && state.status!==404) {
    if(state.status===401 || state.status===403) return <Card>
      <h2 className="trk-cardtitle">Доступ к подписке закрыт</h2>
      <Button variant="line" to="/pricing">Посмотреть тарифы</Button>
    </Card>;
    return <Card>
      <div role="alert"><h2 className="trk-cardtitle">Не удалось загрузить условия</h2></div>
      <Button variant="line" onClick={state.reload}>Загрузить условия ещё раз</Button>
    </Card>;
  }
  if(state.loading&&!state.data)return <Card><output>Загружаем условия…</output></Card>;
  const data=state.data;
  if((!data||state.status===404)&&id&&mode==='checkout')return <Card>
    <h2 className="trk-cardtitle">Не удалось открыть этот заказ</h2>
    <p>На этой версии сервиса история заказов недоступна. Статус оплаты по ссылке подтвердить нельзя.</p>
    <Button variant="line" to={accountPath(product,contextQuery,historyPage)}>Доступ и история заказов</Button>
  </Card>;
  if(!data || state.status===404)return <Card className={'p-access-offer plan-surface plan-surface--paid-dark plan-surface--'+product}>
    <PlanIdentity product={product} price={previewPrice[product]}/>
    <h2 className="trk-cardtitle">Платный доступ пока не запущен</h2>
    <p>Подключить {name[product]} здесь пока нельзя. Бесплатные возможности остаются доступны. Карта не нужна, списаний нет.</p>
    <details className="p-access-details" open><summary><span>Что входит в {name[product]}</span><Icon name="down" size={18}/></summary>
      <Benefits product={product}/>
    </details>
    <div className="p-access-offer-actions"><Button to={product==='plus'?'/teachers':'/tutor/requests'}>{product==='plus'?'Найти репетитора':'Посмотреть заявки'}</Button>
    <Button variant="line" to={'/pricing/#pricing-'+(product==='plus'?'student':'tutor')}>Бесплатные возможности</Button></div>
  </Card>;
  const now=Date.now(), paid=data.paid&&Date.parse(data.paid)>now, trialActive=data.trial&&Date.parse(data.trial)>now;
  return <div className="trk-form p-access-panel"><Card className={mode==='account'?'p-plan-live plan-surface plan-surface--paid-dark plan-surface--'+product:'p-plan-live'}><h2 className="trk-cardtitle">{mode==='account'?<PlanHeadline product={product} role={product==='plus'?'student':'tutor'} price={data.price}/>:id ? 'Тестовый заказ '+name[product] : name[product]+' · '+data.price+' ₽ за 30 дней'}</h2>
    {mode==='account'&&<p className="p-access-lead">{product==='plus'?'Личный план подготовки и тренировки по темам.':'Откликайтесь на заявки учеников со своей ценой.'}</p>}
    {!id&&paid && <p>Оплаченный доступ до {date(data.paid!)}</p>}
    {!id&&trialActive && <p>{paid?'Пробный доступ возобновится после оплаченного периода, до ':'Пробный доступ до '}{date(data.trial!)}</p>}
    {mode==='account'&&!paid&&!trialActive&&<p>Сейчас действует бесплатный уровень.</p>}
    {mode==='account'&&!paid&&!trialActive&&data.trial&&<p>Пробный период закончился {date(data.trial)}. Автоматического списания нет.</p>}
    {mode==='account'&&(paid||trialActive)&&<Button to={product==='plus'?'/me/practice':'/tutor/requests'}>{product==='plus'?'Открыть план':'Открыть заявки'}</Button>}
    {!data.permitted&&!id&&<>
      <p>Для нового заказа Pro нужна одобренная анкета.</p>
      <Button variant="line" to="/tutor/profile">Моя анкета</Button>
    </>}
    {mode==='account'&&<>
      <p className="sm muted">Тестовый доступ без списаний, карты и автопродления. За уроки платят преподавателю напрямую.</p>
      <details className="p-access-details" open><summary><span>Что входит в {name[product]}</span><Icon name="down" size={18}/></summary><Benefits product={product}/></details>
      {data.permitted&&data.sales&&!paid&&!data.trial&&<Button disabled={trial.pending||state.loading} onClick={()=>void trial.run()}>Попробовать 30 дней</Button>}
      {trial.error&&<><FormError error={trial.error}/><Button variant="line" onClick={()=>{trial.reset();state.reload();}}>Проверить статус</Button></>}
      {data.sales&&data.permitted?<Button variant={paid||trialActive||!data.trial?'line':'primary'} to={'/checkout?product='+product+contextQuery}>Оформить доступ</Button>:!data.sales&&<p>Новые покупки приостановлены.</p>}
    </>}
    {mode==='checkout'&&api.previewOrder&&<PreviewCheckout primaryAction key={id??product} product={product} price={data.price} orderId={id} onOpened={ref=>void nav(orderPath(ref,product,contextQuery),{replace:true})} salesOpen={data.sales} eligibleForNewOrder={data.permitted} hasAccess={!!(paid||trialActive)} onConfirmed={state.reload}/>}
  </Card>{mode==='account'&&api.previewHistory&&<Card><History product={product} contextQuery={contextQuery} page={historyPage} setPage={setHistoryPage}/></Card>}
    {mode==='checkout'&&<Button variant="line" to={accountPath(product,contextQuery,id?historyPage:1)}>Доступ и история заказов</Button>}
  </div>;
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
  const fromNotifications=(location.state as {from?:string}|null)?.from===notifications;
  const returnToRequests=role==='tutor'&&requested==='pro'&&params.get('from')==='requests';
  const requestParams = new URLSearchParams();
  if(returnToRequests&&params.get('view')==='mine') requestParams.set('view','mine');
  if(returnToRequests&&params.get('digest')==='latest') requestParams.set('digest','latest');
  const requestQuery=requestParams.toString();
  const fromPricing=(location.state as {pricingOrigin?:string}|null)?.pricingOrigin===role||params.get('from')==='pricing';
  const contextQuery=returnToRequests?'&from=requests'+(requestQuery?'&'+requestQuery:''):fromPricing?'&from=pricing':'';
  return <AppLayout role={role} narrow><PageHeader title={mode==='checkout'?'Оформление доступа':'Доступ и чеки'} back={mode==='checkout'
    ? {to:accountPath(product,contextQuery,id?historyPage:1),label:'Доступ и чеки'}
    : fromPricing ? {to:'/pricing/#pricing-'+role,label:'К сравнению тарифов'} : fromNotifications ? {to:notifications,label:'К уведомлениям'} : returnToRequests ? {to:'/tutor/requests'+(requestQuery?'?'+requestQuery:''),label:'К заявкам'} : {to:role==='tutor'?'/tutor/account':'/me/account',label:'Назад в профиль'}}/>
    {requested!==product?<Card><p>{requested==='pro'?'Pro доступен в режиме преподавателя.':requested==='plus'?'Plus доступен в режиме ученика.':'Такого тарифа нет.'}</p>
      <Button variant="line" to={'/account/subscription?product='+product}>Мой тариф {name[product]}</Button>
      <Button variant="line" to={role==='tutor'?'/tutor/account':'/me/account'}>В свой профиль</Button></Card>:
      <Panel key={user?.id+product} product={product} mode={mode} id={id} contextQuery={contextQuery} historyPage={historyPage} setHistoryPage={setHistoryPage}/>}
  </AppLayout>;
}
export default function SubscriptionPage({mode}:{mode:Mode}){
  return <RequireRole role={['student','tutor']}><PrivatePage mode={mode}/></RequireRole>;
}
