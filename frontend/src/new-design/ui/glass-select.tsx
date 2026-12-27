import {useEffect,useId,useLayoutEffect,useRef,useState,type SelectHTMLAttributes,type KeyboardEvent,type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from './icon';
import './glass-select.css';

type Choice={index:number;value:string;label:string;disabled:boolean};
type Placement={left:number;top:number;width:number;maxHeight:number};
const readChoices=(node:HTMLSelectElement)=>Array.from(node.options,(o,index):Choice=>({index,value:o.value,label:o.label,disabled:o.disabled||Boolean(o.closest('optgroup')?.disabled)}));

/**
 * A single native select remains the form field (label, required validation,
 * serialization, autofill and programmatic selection aren't emulated). Direct
 * pointer/keyboard opening uses a glass listbox instead of platform grey.
 * Multiple/size>1 keep the native list semantics and browser accessibility.
 */
export function GlassSelect({children,onPointerDown,onClick,onKeyDown,onBlur,disabled,multiple,size,...props}:SelectHTMLAttributes<HTMLSelectElement>){
  const node=useRef<HTMLSelectElement>(null),list=useRef<HTMLDivElement>(null);
  const uid=useId(),popupId=uid+'-choices';
  const [choices,setChoices]=useState<Choice[]>([]);
  const [active,setActive]=useState(-1),[placement,setPlacement]=useState<Placement|null>(null);
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState(-1),[host,setHost]=useState<HTMLElement|null>(null);
  const search=useRef({value:'',at:0});
  const custom=!multiple&&(!size||size<=1);
  const close=()=>{setOpen(false);setPlacement(null);search.current={value:'',at:0};};
  const getPlacement=():Placement|null=>{
    if(!node.current)return null;
    const rect=node.current.getBoundingClientRect(),v=window.visualViewport;
    const vl=v?.offsetLeft??0,vt=v?.offsetTop??0,vw=v?.width??window.innerWidth,vh=v?.height??window.innerHeight;
    const width=Math.min(Math.max(rect.width,164),vw-24);
    const left=Math.max(vl+12,Math.min(rect.left,vl+vw-width-12));
    const below=vt+vh-rect.bottom-12,above=rect.top-vt-12;
    const maxHeight=Math.max(80,Math.min(336,Math.max(below,above)-8));
    const natural=Math.min(maxHeight,Math.max(52,(node.current.options.length||1)*44+12));
    return {left,width,maxHeight,top:below>=Math.min(natural,above)?Math.min(rect.bottom+8,vt+vh-natural-12):Math.max(vt+12,rect.top-natural-8)};
  };
  const reveal=()=>{
    if(!node.current||disabled||!custom)return;
    const next=readChoices(node.current);
    const current=next.find(o=>o.index===node.current?.selectedIndex&&!o.disabled)??next.find(o=>!o.disabled);
    if(!current)return;
    setChoices(next);setSelected(node.current.selectedIndex);setHost(node.current.closest<HTMLDialogElement>('dialog[open]')??document.body);setActive(current.index);setPlacement(getPlacement());setOpen(true);
  };
  const choose=(index:number)=>{
    const el=node.current,choice=choices.find(o=>o.index===index);
    if(!el||!choice||choice.disabled)return;
    close();
    el.focus({preventScroll:true});
    if(el.selectedIndex!==choice.index){
      el.selectedIndex=choice.index;
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    }
  };
  useLayoutEffect(()=>{
    if(!open||!list.current)return;
    const popup=list.current;
    if(typeof popup.showPopover==='function'){
      try{popup.showPopover();}catch{/* Inline portal remains available to older browsers. */}
    }
    return ()=>{if(typeof popup.hidePopover==='function'&&popup.matches(':popover-open'))popup.hidePopover();};
  },[open]);
  useLayoutEffect(()=>{
    if(!open)return;
    list.current?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'});
  },[active,open]);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{
      if(!node.current?.contains(e.target as Node)&&!list.current?.contains(e.target as Node)){setOpen(false);setPlacement(null);}
    };
    const reposition=()=>{
      if(!node.current?.isConnected){setOpen(false);setPlacement(null);return;}
      setPlacement(getPlacement());
    };
    document.addEventListener('pointerdown',outside,true);
    window.addEventListener('resize',reposition);
    window.addEventListener('scroll',reposition,true);
    window.visualViewport?.addEventListener('resize',reposition);
    window.visualViewport?.addEventListener('scroll',reposition);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      window.removeEventListener('resize',reposition);
      window.removeEventListener('scroll',reposition,true);
      window.visualViewport?.removeEventListener('resize',reposition);
      window.visualViewport?.removeEventListener('scroll',reposition);
    };
  },[open]);
  const key=(e:KeyboardEvent<HTMLSelectElement>)=>{
    onKeyDown?.(e);
    if(e.defaultPrevented||!custom||disabled)return;
    if(!open){
      if(['ArrowDown','ArrowUp','Enter',' '].includes(e.key)){e.preventDefault();reveal();}
      return;
    }
    const available=choices.filter(o=>!o.disabled),i=available.findIndex(o=>o.index===active);
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return;}
    if(e.key==='Tab'){close();return;}
    if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(active);return;}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'||e.key==='Home'||e.key==='End'){
      e.preventDefault();
      const next=e.key==='Home'?0:e.key==='End'?available.length-1:e.key==='ArrowDown'?Math.min(i+1,available.length-1):Math.max(i-1,0);
      if(available[next])setActive(available[next].index);
      return;
    }
    if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      e.preventDefault();
      const now=Date.now(),prefix=(now-search.current.at>700?'':search.current.value)+e.key.toLocaleLowerCase('ru');
      search.current={value:prefix,at:now};
      const found=[...available.slice(i+1),...available.slice(0,i+1)].find(o=>o.label.toLocaleLowerCase('ru').startsWith(prefix));
      if(found)setActive(found.index);
    }
  };
  // A real native select already provides form semantics; the companion popup is an ARIA listbox.
  /* oxlint-disable jsx-a11y/prefer-tag-over-role */
  const popup=open&&placement&&host?
    createPortal(<div ref={list} id={popupId} role="listbox" aria-label="Варианты выбора" className="trk-glass-options"
      {...(typeof HTMLElement!=='undefined'&&'showPopover' in HTMLElement.prototype?{popover:'manual' as const}:{})}
      style={placement as CSSProperties}>
      {choices.map(o=><div key={o.index} id={popupId+'-'+o.index} role="option" aria-selected={selected===o.index} aria-disabled={o.disabled||undefined}
        data-active={active===o.index||undefined} className="trk-glass-option" tabIndex={-1} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(o.index)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(o.index);}}}>
        <span>{o.label}</span>{selected===o.index&&<Icon name="check"/>}
      </div>)}
    </div>,host):null;
  /* oxlint-enable jsx-a11y/prefer-tag-over-role */
  return <><select {...props} ref={node} disabled={disabled} multiple={multiple} size={size}
    aria-expanded={custom?open:undefined} aria-controls={open?popupId:undefined} aria-activedescendant={open&&active>=0?popupId+'-'+active:undefined}
    onPointerDown={e=>{onPointerDown?.(e);if(!e.defaultPrevented&&custom&&!disabled&&e.button===0){e.preventDefault();e.currentTarget.focus({preventScroll:true});if(open)close();else reveal();}}}
    onClick={e=>{onClick?.(e);if(custom&&!disabled)e.preventDefault();}}
    onKeyDown={key} onBlur={e=>{onBlur?.(e);if(e.relatedTarget&&!list.current?.contains(e.relatedTarget))close();}}>{children}</select>{popup}</>;
}
