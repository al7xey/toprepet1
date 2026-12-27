import type {ReactNode} from 'react';

export type PlanProduct = 'free'|'plus'|'pro';
export type PlanRole = 'student'|'tutor';
const titles = {free:'Free',plus:'Plus',pro:'Pro'} as const;

/** The plan identity uses typography and a small tier label, never a colored card or illustration.
 * The role stays part of the caller contract for account and catalog surfaces. */
export function PlanHeadline({product,price,children}:{product:PlanProduct;role:PlanRole;price?:number;children?:ReactNode}) {
  return <span className="plan-headline">
    <span className="plan-headline-copy"><span className="plan-label-row"><span className="plan-chip">{titles[product]}</span>{children}</span><span className="trk-sr"> · </span>
      <span className="plan-price">{product==='free'?'Бесплатно':<>{price} ₽ <small>за 30 дней</small></>}</span>
    </span>
  </span>;
}
