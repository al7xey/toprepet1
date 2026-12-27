import {useEffect, useState, type MouseEvent} from 'react';
import {useHref} from 'react-router-dom';
import { allFree, plusBenefits, previewPrice, proBenefits, studentFreeBenefits, tutorFreeBenefits } from '../../lib/product-terms';
import { PublicLayout } from '../../layout/layouts';
import { api } from '../../api';
import { useSession } from '../../api/session';
import {useQuery} from '../../api/hooks';
import {readSubscriptionTerms,subscriptionActive} from '../../lib/subscription-terms';
import { Button, Card, Icon, PageHeader } from '../../ui';
import {PlanHeadline} from '../shared/plan-headline';
import '../../ux-account-surfaces.css';
import './pricing.css';

const groups = [
  {
    role: 'student',
    audience: 'Ученику',
    free: studentFreeBenefits,
    paid: {
      name: 'Plus',
      price: previewPrice.plus,
      benefits: [
        ...plusBenefits,
        allFree,
      ],
      action: 'Оформить Plus',
      to: '/account/subscription?product=plus&from=pricing',
    },
  },
  {
    role: 'tutor',
    audience: 'Репетитору',
    free: tutorFreeBenefits,
    paid: {
      name: 'Pro',
      price: previewPrice.pro,
      benefits: [...proBenefits,allFree],
      action: 'Оформить Pro',
      to: '/account/subscription?product=pro&from=pricing',
    },
  },
] as const;

export default function PricingPage() {
  const { user } = useSession();
  const ownProduct=user?.role==='tutor'?'pro':user?.role==='student'?'plus':null;
  // Demo has no payment/trial API. In the server-backed build, read only the
  // signed-in account's own plan before offering a new subscription.
  const current=useQuery(user&&ownProduct&&api.mode!=='mock'?'pricing-plan-'+user.id+'-'+ownProduct:null,
    ()=>readSubscriptionTerms(ownProduct!));
  const orderedGroups = user?.role==='tutor' ? [groups[1],groups[0]] : groups;
  const pricingHref = useHref('/pricing/');
  const [fragment,setFragment]=useState('');
  useEffect(()=>{
    const update=()=>setFragment(window.location.hash);
    update(); window.addEventListener('hashchange',update);
    return ()=>window.removeEventListener('hashchange',update);
  },[]);
  const jump=(event:MouseEvent<HTMLAnchorElement>,id:string)=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return;
    event.preventDefault();
    if(window.location.hash!=='#'+id) window.location.hash=id;
    const target=document.getElementById(id);
    // WebKit can paint a keyboard outline on a programmatically focused heading
    // after a tap. Preserve focus and keyboard affordance, but not a pointer ring.
    if(target){
      target.toggleAttribute('data-plan-pointer-focus',event.detail>0);
      if(event.detail>0)target.addEventListener('blur',()=>target.removeAttribute('data-plan-pointer-focus'),{once:true});
      target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
    }
  };
  return <PublicLayout tight><div className="plan-page"><div className="plan-page-intro"><PageHeader title="Сравнение тарифов" /><p>Начните бесплатно или выберите дополнительные возможности.</p></div>

    <nav className="account-pricing-jumps" aria-label="Тарифы по роли">
      {orderedGroups.map(group=><a key={group.role} href={pricingHref+'#pricing-'+group.role}
        aria-current={(!fragment&&group.role===orderedGroups[0].role) || fragment==='#pricing-'+group.role || fragment==='#plan-'+group.paid.name.toLowerCase()?'location':undefined}
        onClick={event=>jump(event,'pricing-'+group.role)}>{group.audience}</a>)}
    </nav>
    <div className="account-pricing-note"><span className="plan-no-fee"><strong>0% комиссии за уроки</strong></span><div><p>30 пробных дней по желанию, без карты и автосписаний.</p> <p>{api.previewOrder?'Условия подключения проверяются после входа. На тестовом стенде без списаний.':'Подключение пока недоступно.'}</p></div><details className="plan-payment-detail"><summary>Оплата напрямую <Icon name="down" size={14}/></summary><p>Оплата напрямую репетитору. Уроки не входят в подписку.</p></details></div>
    <div className="account-pricing-groups">{orderedGroups.map(group => {
      const plan = group.paid, product=plan.name.toLowerCase();
      return <section key={group.role} aria-labelledby={'pricing-' + group.role} className="account-pricing-group">
        <div className="plan-group-head"><h2 data-public-anchor tabIndex={-1} id={'pricing-' + group.role} className="trk-cardtitle">{group.audience}</h2>
          <a className="plan-quick-link" aria-label={'К '+plan.name+' за '+plan.price+' ₽'} href={pricingHref+'#plan-'+product} onClick={event=>jump(event,'plan-'+product)}>{plan.name} · {plan.price} ₽ <Icon name="down" size={14}/></a>
        </div>
        <section className="account-pricing-grid" aria-label="Сравнение планов">
          <Card as="article" className="account-pricing-card plan-surface plan-row-inline plan-surface--free">
            <h3 className="account-price-line"><PlanHeadline product="free" role={group.role}/></h3>
            <ul className="plan-feature-list">{group.free.map(benefit => <li key={benefit}><span className="plan-feature-check"><Icon name="check" size={15}/></span><span>{benefit}</span></li>)}</ul>
            <div className="plan-row-actions">{group.role === 'student'
              ? <Button to="/teachers" variant="line">Найти репетитора</Button>
              : <Button to={user?.role === 'tutor' ? '/tutor/profile' : '/for-repetitor'} variant="line">{user?.role === 'tutor' ? 'Моя анкета' : 'Как стать репетитором'}</Button>}</div>
          </Card>
          <Card as="article" className={'account-pricing-card account-pricing-paid plan-surface plan-row-inline plan-surface--paid-dark plan-surface--'+product}>
            <h3 data-public-anchor tabIndex={-1} id={'plan-'+product} className="account-price-line"><PlanHeadline product={group.role==='student'?'plus':'pro'} role={group.role} price={plan.price}/></h3>
            <ul className="plan-feature-list">{plan.benefits.map(benefit => <li key={benefit}><span className="plan-feature-check"><Icon name="check" size={15}/></span><span>{benefit}</span></li>)}</ul>
            <div className="plan-row-actions">{!user || group.role === user.role
              ? <Button to={plan.to} state={{pricingOrigin:group.role}}>{user&&api.mode!=='mock'&&(current.loading||!!current.error||!current.data||subscriptionActive(current.data)||!current.data.sales||!current.data.permitted)?'Мой '+plan.name:plan.action}</Button>
              : <>
                <p className="muted sm">Доступен в режиме {group.role === 'tutor' ? 'преподавателя' : 'ученика'}.</p>
                {user.canSwitchRole && api.switchRole && <Button to={user.role === 'tutor' ? '/tutor/account' : '/me/account'} variant="line">Сменить режим в профиле</Button>}
              </>}</div>
          </Card>
        </section>
      </section>;
    })}</div></div>
  </PublicLayout>;
}
