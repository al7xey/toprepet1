import {useId} from 'react';
import {Link} from 'react-router-dom';
import {api} from '../../api';
import {useQuery} from '../../api/hooks';
import type {Placement} from '../../api/types';
import {Icon} from '../../ui';
import {previewPrice} from '../../lib/product-terms';
import './account-access.css';

export function tutorAccessSummary(placement:Placement|undefined) {
  const pro=placement?.pro;
  if (!placement || !pro) return 'Подключение Pro пока недоступно';
  const date=(iso:string)=>new Date(iso).toLocaleString('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})+' МСК';
  if(pro.tier==='paid' && pro.paidUntil) return 'Pro оплачен до '+date(pro.paidUntil);
  if(pro.tier==='trial' && pro.trialUntil) return 'Пробный Pro до '+date(pro.trialUntil);
  if(pro.salesOpen===false) return 'Новые подключения Pro приостановлены';
  if(!placement.published) return 'Pro доступен после одобрения анкеты';
  return 'Pro · '+pro.price+' ₽ за 30 дней · Отклики на заявки';
}

/** Reuse the existing receipts row, not another promotional card or buy button.
 * A profile read never creates an order or starts the trial. */
export function TutorAccessRow({owner}:{owner?:string}) {
  const title=useId(), description=useId();
  const placement=useQuery(owner&&api.changePro?'cabinet-plan-'+owner:null,()=>api.getPlacement());
  const hint=placement.loading?'Проверяем доступ Pro…':placement.error?'Проверить статус Pro и заказы':api.mode==='mock'&&!api.changePro ? `Free и Pro · ${previewPrice.pro} ₽ / 30 дней` : tutorAccessSummary(placement.data);
  return <Link className="trk-navrow tutor-access-row" to="/account/subscription?product=pro"
    state={{from:'/tutor/account'}} aria-labelledby={title} aria-describedby={description}>
    <Icon name="wallet"/><span><span id={title}>Доступ и чеки</span><small id={description}>{hint}</small></span><Icon name="right"/>
  </Link>;
}
