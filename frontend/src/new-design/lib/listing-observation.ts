import {useEffect, useSyncExternalStore, type RefObject} from 'react';
import {cookieChoice, COOKIE_CONSENT_EVENT} from '../../shared/lib/cookie-consent';
import {api} from '../api';

const subscribe=(listener:()=>void)=>{
  window.addEventListener(COOKIE_CONSENT_EVENT,listener);
  window.addEventListener('storage',listener);
  document.addEventListener('visibilitychange',listener);
  return ()=>{window.removeEventListener(COOKIE_CONSENT_EVENT,listener);window.removeEventListener('storage',listener);document.removeEventListener('visibilitychange',listener);};
};
const allowed=()=>import.meta.env.VITE_LOCAL_JOURNEYS==='1' && document.visibilityState==='visible' && cookieChoice()==='all';
const no=()=>false;

export function useListingProfile(id?:string) {
  const enabled=useSyncExternalStore(subscribe,allowed,no);
  useEffect(()=>{if(enabled && id) void api.observeListing?.('profile',[id]);},[id,enabled]);
}
export function useListingImpressions(host:RefObject<HTMLElement|null>,loaded:unknown[]|undefined) {
  const enabled=useSyncExternalStore(subscribe,allowed,no);
  useEffect(()=>{
    if(!enabled || !loaded?.length || !host.current || !api.observeListing || typeof IntersectionObserver==='undefined') return;
    const obs=new IntersectionObserver(entries=>{
      const ids:string[]=[];
      for(const entry of entries){
        if(!entry.isIntersecting || entry.intersectionRatio<0.25)continue;
        const id=(entry.target as HTMLElement).dataset.tutorId;
        if(id)ids.push(id);
        obs.unobserve(entry.target);
      }
      if(allowed() && ids.length) void api.observeListing?.('impression',ids);
    },{threshold:0.25});
    host.current.querySelectorAll('a[data-tutor-id]').forEach(node=>obs.observe(node));
    return ()=>obs.disconnect();
  },[host,loaded,enabled]);
}
