import {api} from '../api';
import {previewPrice} from './product-terms';
export type Product = 'plus'|'pro';
export type SubscriptionTerms = {price:number;sales:boolean;permitted:boolean;revision:number;paid:string|null;trial:string|null};

export async function readSubscriptionTerms(product:Product):Promise<SubscriptionTerms|null> {
  if(product==='pro'){
    const {pro,published}=await api.getPlacement();
    return pro?{price:pro.price,sales:pro.salesOpen!==false,permitted:published,revision:pro.revision,paid:pro.paidUntil,trial:pro.trialUntil}:null;
  }
  const plan=await api.practice?.();
  return plan?{price:previewPrice.plus,sales:plan.salesOpen!==false,permitted:true,revision:plan.revision,paid:plan.paidEnd,trial:plan.trialEnd}:null;
}

export function subscriptionActive(data:SubscriptionTerms|null|undefined,now=Date.now()):boolean {
  return !!(data?.paid&&Date.parse(data.paid)>now || data?.trial&&Date.parse(data.trial)>now);
}
