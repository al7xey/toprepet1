import {useEffect} from 'react';
import {useLocation} from 'react-router-dom';
import {COOKIE_CONSENT_EVENT} from '../../shared/lib/cookie-consent';
import {api} from '../api';
import {useSession} from '../api/session';
import {chooseProduct,rememberTraffic} from './journey';

export function JourneyObserver(){
  const {pathname,search}=useLocation();
  const {user}=useSession();
  const role=user?.role, accountId=user?.id;
  useEffect(()=>{
    const start=()=>{
      if (role && role!=='student') return;
      const params=new URLSearchParams(search);
      rememberTraffic(params);
      // Only a site-local path can carry intent through the sign-in redirect.
      const next=params.get('next')??'';
      const product=chooseProduct(pathname)??(/^\/(login|signup)\/?$/.test(pathname) && /^\/(?!\/)/.test(next)?chooseProduct(next.split(/[?#]/)[0]):undefined);
      if(product)void api.beginJourney?.(product);
    };
    start();window.addEventListener(COOKIE_CONSENT_EVENT,start);return()=>window.removeEventListener(COOKIE_CONSENT_EVENT,start);
  },[pathname,search,role,accountId]);
  return null;
}
