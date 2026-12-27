import {describe,expect,it} from 'vitest';
import type {Placement,ProState} from '../../api/types';
import {tutorAccessSummary} from './account-access';

const base:Placement={mode:'free',visible:true,published:true,endsAt:null,trialEndsAt:null,mockPriceRub:null,lastOrder:null};
const pro:ProState={tier:'free',revision:1,paidUntil:null,trialUntil:null,price:499,receipt:null,visibility:'catalog',salesOpen:true};
describe('Подписка в кабинете преподавателя',()=>{
  it('не обещает покупку без доступа сервера',()=>{
    expect(tutorAccessSummary(base)).toMatch(/пока недоступно/);
    expect(tutorAccessSummary({...base,pro:{...pro,salesOpen:false}})).toMatch(/приостановлены/);
    expect(tutorAccessSummary({...base,published:false,pro})).toMatch(/одобрения/);
  });
  it('объясняет стоимость, период и пользу до оформления',()=>{
    expect(tutorAccessSummary({...base,pro})).toBe('Pro · 499 ₽ за 30 дней · Отклики на заявки');
  });
  it('показывает действующий доступ, даже когда остановлены новые покупки',()=>{
    const end='2027-01-19T23:30:00Z';
    expect(tutorAccessSummary({...base,pro:{...pro,tier:'paid',salesOpen:false,paidUntil:end}})).toMatch(/оплачен до 20.*02:30 МСК/);
    expect(tutorAccessSummary({...base,pro:{...pro,tier:'trial',trialUntil:end}})).toMatch(/Пробный Pro до 20.*02:30 МСК/);
  });
});
