import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {useSession} from '../../api/session';
import {Button} from '../../ui';
import './list-window.css';

const chunk=12;
function readLimit(key:string):number {
  try {const v=Number(sessionStorage.getItem(key));return Number.isSafeInteger(v)&&v>=chunk?Math.min(v,12000):chunk;}catch{return chunk}
}
/** Reveal a loaded private list in place. Never fetch, reorder or lose the user's
 * expanded window when they come back from a child route. Only a count is persisted. */
export function StudentWindow<T>({items,scope,selector,children}:{items:T[];scope:string;selector:string;children:(visible:T[])=>ReactNode}){
  const {user}=useSession();
  const storageKey='toprepet-student-window:'+user?.id+':'+scope;
  const [window,setWindow]=useState(()=>({key:storageKey,limit:readLimit(storageKey)}));
  const limit=window.key===storageKey?window.limit:readLimit(storageKey);
  const shown=Math.min(items.length,limit);
  const itemsRef=useRef<HTMLDivElement>(null);
  const pendingFocus=useRef<{index:number;focus:boolean}|null>(null);
  useLayoutEffect(()=>{
    const next=pendingFocus.current;if(!next)return;
    pendingFocus.current=null;
    const item=itemsRef.current?.querySelectorAll<HTMLElement>(selector)[next.index];
    if(!item)return;
    const control=item.querySelector<HTMLElement>('a,button');
    if(next.focus)control?.focus({preventScroll:true});
    item.scrollIntoView({block:'start',behavior:'instant'});
  },[shown,selector]);
  return <div className="student-window">
    <div ref={itemsRef} className="student-window-items">{children(items.slice(0,shown))}</div>
    {items.length>chunk && <div className="student-window-controls">
      <output className="muted sm">Показано {shown} из {items.length}</output>
      {shown<items.length && <Button variant="line" onClick={()=>{
        pendingFocus.current={index:shown,focus:!!document.activeElement?.closest('.student-window-controls')};
        const next=shown+chunk;setWindow({key:storageKey,limit:next});
        try{sessionStorage.setItem(storageKey,String(next))}catch{/* optional restore */}
      }}>Показать еще {Math.min(chunk,items.length-shown)}</Button>}
    </div>}
  </div>;
}
