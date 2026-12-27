import {useState} from 'react';
import {Link} from 'react-router-dom';
import {useSession} from '../../api/session';
import {previewPrice} from '../../lib/product-terms';
import {Icon} from '../../ui';
import {PlanHeadline} from './plan-headline';
import './plan-preview.css';

const roles={
  student:{audience:'Ученику',product:'Plus',cost:previewPrice.plus,free:['Поиск и запись к репетитору','Тесты и 10 ответов ИИ в день'],paid:['Личный план и практика','Больше ответов ИИ, задачи по фото']},
  tutor:{audience:'Репетитору',product:'Pro',cost:previewPrice.pro,free:['Анкета в каталоге','Переписка и запись'],paid:['Отклики со своей ценой','Статистика и помощник']},
} as const;
type Audience=keyof typeof roles;

/** A preview, never a checkout. Guest switches locally; existing accounts see their role. */
export function HomePlanPreview(){
  const {user}=useSession();
  const [picked,setPicked]=useState<Audience>('student');
  const role=user?.role==='tutor'||user?.role==='student'?user.role:picked;
  const entry=roles[role];
  return <section className="home-plan-peek" aria-labelledby="home-plan-title">
    <div className="home-plan-head"><div><h2 id="home-plan-title">Тарифы</h2><p>Бесплатный старт, больше возможностей по желанию.</p></div>
      {!user ? <fieldset className="home-plan-pick" aria-label="Для кого тариф">
        {(Object.keys(roles) as Audience[]).map(key=><button type="button" key={key} aria-pressed={key===role} onClick={()=>setPicked(key)}>{roles[key].audience}</button>)}
      </fieldset> : <span className="home-plan-audience">{entry.audience}</span>}
    </div>
    <div className="home-plan-grid">
      <div className="plan-surface plan-surface--free"><PlanHeadline product="free" role={role}/>
        <ul className="plan-feature-list">{entry.free.map(benefit=><li key={benefit}><span className="plan-feature-check"><Icon name="check" size={14}/></span><span>{benefit}</span></li>)}</ul>
      </div>
      <div className={'plan-surface plan-surface--'+entry.product.toLowerCase()}><PlanHeadline product={role==='student'?'plus':'pro'} role={role} price={entry.cost}/>
        <ul className="plan-feature-list">{entry.paid.map(benefit=><li key={benefit}><span className="plan-feature-check"><Icon name="check" size={14}/></span><span>{benefit}</span></li>)}</ul>
      </div>
    </div>
    <div className="home-plan-foot"><span>Без комиссии за уроки</span><Link className="home-plan-link" to={'/pricing/#pricing-'+role}>Сравнить тарифы <Icon name="right" size={16}/></Link></div>
  </section>;
}
