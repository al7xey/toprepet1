import {useId, type ReactNode} from 'react';

export type PlanProduct = 'free'|'plus'|'pro';
export type PlanRole = 'student'|'tutor';
const titles = {free:'Free',plus:'Plus',pro:'Pro'} as const;

/** A small vector illustration, not a clickable control or an image loaded from outside the site. */
export function PlanEmblem({product,role}:{product:PlanProduct;role:PlanRole}) {
  const gradient=useId();
  const fill=`url(#${gradient})`;
  return <span className="plan-emblem" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" focusable="false">
    <defs><linearGradient id={gradient} x1="12" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse"><stop stopColor="currentColor" stopOpacity=".42"/><stop offset="1" stopColor="currentColor" stopOpacity=".85"/></linearGradient></defs>
    {product==='plus' ? <>
      <path d="M10 19 23 30 32 12 41 30 54 19 49 48Q48 52 44 52H20Q16 52 15 48Z" fill={fill} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
      <path d="M18 45h28M11 20l12 10 9-17 9 17 12-10" stroke="white" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </> : product==='pro' ? <>
      <path d="M36 8 13 36h17l-3 20 24-30H34Z" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
      <path d="M35 10 16 34h15M49 28 30 52" stroke="white" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </> : role==='student' ? <>
      <path d="M19 30v13c8 7 18 7 26 0V30" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
      <path d="M6 24 32 11l26 13-26 13Z" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
      <path d="m7 24 25-12 25 12M53 27v18" stroke="white" strokeOpacity=".68" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M53 28v18m0 0-2 4m2-4 2 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
    </> : <>
      <path d="m10 24 22-12 22 12-22 12Z" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
      <path d="m10 34 22 12 22-12v7L32 53 10 41Z" fill={fill} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
      <path d="m10 24 22 12 22-12v7L32 43 10 31Z" fill={fill} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
      <path d="m11 24 21 11 21-11M11 35l21 11 21-11" stroke="white" strokeOpacity=".74" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </>}
  </svg></span>;
}

/** Shared price language across the showcase, homepage and account offer. */
export function PlanHeadline({product,role,price,children}:{product:PlanProduct;role:PlanRole;price?:number;children?:ReactNode}) {
  return <span className="plan-headline">
    <span className="plan-headline-copy"><span className="plan-label-row"><span className="plan-chip">{titles[product]}</span>{children}</span><span className="trk-sr"> · </span>
      <span className="plan-price">{product==='free'?'Бесплатно':<>{price} ₽ <small>за 30 дней</small></>}</span>
    </span><PlanEmblem product={product} role={role}/>
  </span>;
}
