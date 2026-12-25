import {describe, expect, it} from 'vitest';
import {guestContactBack, guestProfileContactState, guestReadyContactState} from './guest-contact-return';

describe('guest contact UI return destinations',()=>{
  it('keeps only the same profile subject/duration and safe catalogue breadcrumb',()=>{
    const s=guestProfileContactState('anna','?subject=math&durationMin=45&other=https://example.invalid/',{back:'/teachers/?query=math',catalogAnchor:{key:'a',tutorId:'anna',savedAt:1,scrollY:50,count:2}});
    expect(guestContactBack(s,'anna')).toEqual({to:'/teachers/anna/?subject=math&durationMin=45',label:'К анкете',state:{back:'/teachers/?query=math',catalogAnchor:{key:'a',tutorId:'anna',savedAt:1,scrollY:50,count:2},afterContact:true}});
  });
  it('ignores a mismatched tutor, external or private destinations, and arbitrary query keys',()=>{
    const s=guestProfileContactState('anna','?subject=math&next=//external.invalid',{back:'https://example.invalid'});
    expect(guestContactBack(s,'other')).toEqual({to:'/teachers/other/',label:'К анкете'});
    expect(guestContactBack(s,'anna')).toEqual({to:'/teachers/anna/?subject=math',label:'К анкете',state:{afterContact:true}});
    expect(guestContactBack({guestContactReturn:{kind:'profile',tutor:'anna',origin:{back:'/me/account'}}},'anna').state).toEqual({afterContact:true});
  });
  it('returns a direct Ready CTA to the Ready list and only its safe catalogue context',()=>{
    expect(guestContactBack(guestReadyContactState('anna','/teachers/?sort=price_asc'),'anna')).toEqual({to:'/ready',label:'К готовым помочь сейчас',state:{catalogBack:'/teachers/?sort=price_asc'}});
    expect(guestContactBack(guestReadyContactState('anna','//example.invalid'),'anna').state).toEqual({catalogBack:undefined});
  });
});
