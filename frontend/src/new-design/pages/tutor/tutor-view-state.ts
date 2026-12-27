import {useState} from 'react';
import {useSession} from '../../api/session';

/** Preserve only tutor-authored view filters in this browser tab, separated
 * by account and feature. No fetched student records or server grants are stored. */
export function useTutorViewState(section: string, initial=''): [string,(value:string)=>void] {
  const {user}=useSession();
  const key=user?.role==='tutor' ? 'toprepet-tutor-view:'+user.id+':'+section : null;
  const [stored,setStored]=useState<{key:string|null;value:string}>(()=>{
    try{return {key,value:key?sessionStorage.getItem(key)??initial:initial};}
    catch{return {key,value:initial};}
  });
  const value=stored.key===key?stored.value:initial;
  function change(next:string){
    setStored({key,value:next});
    try{
      if(key){if(next===initial)sessionStorage.removeItem(key);else sessionStorage.setItem(key,next);}
    }catch{/* the filter remains usable if local storage is unavailable */}
  }
  return [value,change];
}
