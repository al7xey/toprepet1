import {useState} from 'react';
import {Link} from 'react-router-dom';
import {useSession} from '../../api/session';
import {previewPrice} from '../../lib/product-terms';
import {Icon} from '../../ui';
import '../../ui/plan-material.css';
import './plan-preview.css';

const roles={
  student:{audience:'Ученику',product:'Plus',cost:previewPrice.plus,free:'Поиск, переписка и запись',paid:'Личный план и практика'},
  tutor:{audience:'Репетитору',product:'Pro',cost:previewPrice.pro,free:'Анкета, переписка и запись',paid:'Отклики на заявки учеников'},
} as const;
type Audience=keyof typeof roles;

/** A preview, never a checkout. Guest switches locally; existing accounts see their role. */
export function HomePlanPreview(){
  const {user}=useSession();
  const [picked,setPicked]=useState<Audience>('student');
  const role=user?.role==='tutor'||user?.role==='student'?user.role:picked;
  const entry=roles[role];
  return <section className="home-plan-peek" aria-labelledby="home-plan-title">
    <div className="home-plan-head"><h2 id="home-plan-title">Тарифы</h2>
      {!user ? <div className="home-plan-pick" role="group" aria-label="Для кого тариф">
        {(Object.keys(roles) as Audience[]).map(key=><button type="button" key={key} aria-pressed={key===role} onClick={()=>setPicked(key)}>{roles[key].audience}</button>)}
      </div> : <span className="home-plan-audience">{entry.audience}</span>}
    </div>
    <div className="home-plan-grid">
      <div className="plan-surface plan-surface--free"><span className="plan-chip">Free</span>
        <strong>Бесплатно</strong><span>{entry.free}</span></div>
      <div className={'plan-surface plan-surface--'+entry.product.toLowerCase()}><span className="plan-chip">{entry.product}</span>
        <strong>{entry.cost} ₽ <small>/ 30 дней</small></strong><span>{entry.paid}</span></div>
    </div>
    <Link className="home-plan-link" to={'/pricing/#pricing-'+role}>Сравнить тарифы <Icon name="right" size={16}/></Link>
  </section>;
}
