import {cookieChoice} from '../../shared/lib/cookie-consent';
export type Product='catalog'|'request'|'assistant'|'test';
export type Traffic='community'|'search'|'ad'|'recommend'|'unknown'|'unmarked';
export interface Journey {token:string; product:Product; traffic:Traffic; at:number}
const KEY='toprepet-local-product-journey', LANDING=KEY+'-landing', TTL=30*60_000;
const products:Product[]=['catalog','request','assistant','test'];
const categories:Traffic[]=['community','search','ad','recommend','unknown','unmarked'];
const allowed=()=>import.meta.env.VITE_LOCAL_JOURNEYS==='1' && cookieChoice()==='all';
let opening:string|undefined;
const methods=new Map<string,{method:'profile'|'reply';at:number}>();
export function clearJourney(){if(import.meta.env.VITE_LOCAL_JOURNEYS!=='1')return;try{sessionStorage.removeItem(KEY);sessionStorage.removeItem(LANDING);}catch{/* optional */}opening=undefined;methods.clear();}
export function chooseProduct(path:string):Product|undefined {
  if (/^\/teachers(?:\/|$)/.test(path)) return 'catalog';
  if (/^\/me\/requests\/new\/?$/.test(path)) return 'request';
  if (/^\/(assistant|me\/chats\/assistant)(?:\/|$)/.test(path)) return 'assistant';
  if (/^\/learn(?:\/|$)/.test(path)) return 'test';
}
export function rememberTraffic(params:URLSearchParams){
  if (!allowed()){clearJourney();return;}
  try{
    const old=JSON.parse(sessionStorage.getItem(LANDING)??'null');
    if (old && Date.now()-old.at>=0 && Date.now()-old.at<TTL) return;
    const medium=params.get('utm_medium');
    const groups:Record<string,Traffic>={community:'community',social:'community',organic:'search',search:'search',paid:'ad',cpc:'ad',referral:'recommend',recommend:'recommend'};
    const value=medium?(Object.prototype.hasOwnProperty.call(groups,medium.toLowerCase())?groups[medium.toLowerCase()]:'unknown'):'unmarked';
    sessionStorage.setItem(LANDING,JSON.stringify({category:value,at:Date.now()}));
  }catch{/* No blocked navigation. Never persist the query, URL or referrer. */}
}
export function currentJourney(product?:Product):Journey|undefined{
  if (!allowed()){clearJourney();return;}
  try{
    const prev=JSON.parse(sessionStorage.getItem(KEY)??'null');
    if(prev && products.includes(prev.product) && categories.includes(prev.traffic) && typeof prev.token==='string' && Date.now()-prev.at>=0 && Date.now()-prev.at<TTL)return prev;
    if(!product)return;
    const landing=JSON.parse(sessionStorage.getItem(LANDING)??'null');
    const traffic=landing && categories.includes(landing.category) && Date.now()-landing.at<TTL?landing.category:'unmarked';
    const value={product,traffic,token:crypto.randomUUID(),at:Date.now()};
    sessionStorage.setItem(KEY,JSON.stringify(value));return value;
  }catch{/* Storage or consent is never required to use a product. */}
}
export function journeyPayload(){const j=currentJourney();return j?{journeyToken:j.token}:{};}
export function choseProfile(tutor:string){if(allowed())opening=tutor;}
export function openedChat(tutor:string,id:string){if(allowed() && opening===tutor)methods.set(id,{method:'profile',at:Date.now()});opening=undefined;}
export function choseReply(id:string){if(allowed())methods.set(id,{method:'reply',at:Date.now()});}
export function contactMethod(id:string){const state=methods.get(id);return allowed()&&state&&Date.now()-state.at<TTL?state.method:undefined;}
