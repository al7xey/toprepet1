import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { documentScale } from '../../shared/ui/document-scale';

type Box = { x: number; y: number; w: number; h: number };
type Cell = { element: HTMLElement; box: Box; center: number };
type Gesture = { id: number; x: number; y: number; offset: number; moved: boolean; direct?: DirectMotion };
type Bounds = ReturnType<typeof lensViewportRect>;
type DirectMotion = {
  host: HTMLElement; surface: HTMLElement; rows: Cell[]; bounds: Bounds;
  scale: number; edge: number; scroll: number; client: number; frame: number;
  lastTarget?: HTMLElement; painted?: Box; cleanup?: () => void;
};
const lensProperties = ['--ix','--iy','--iw','--ih'] as const;

function layoutFrame(host: HTMLElement) {
  const rect=host.getBoundingClientRect();
  return {rect,sx:rect.width/(host.offsetWidth||1)||1,sy:rect.height/(host.offsetHeight||1)||1,
    x:host.scrollLeft-host.clientLeft,y:host.scrollTop-host.clientTop};
}
function boxInFrame(element: HTMLElement, frame: ReturnType<typeof layoutFrame>): Box {
  const row=element.getBoundingClientRect();
  return { x:(row.left-frame.rect.left)/frame.sx+frame.x,
    y:(row.top-frame.rect.top)/frame.sy+frame.y, w:row.width/frame.sx, h:row.height/frame.sy };
}
/** Fractional coordinates in the actual rail's padding box, including scroll. */
export function lensLayoutBox(host:HTMLElement, element:HTMLElement):Box {
  return boxInFrame(element,layoutFrame(host));
}
function releaseDirect(direct:DirectMotion|undefined) {
  if(!direct)return;
  cancelAnimationFrame(direct.frame);
  direct.cleanup?.();
  for(const name of lensProperties) direct.surface.style.removeProperty(name);
  direct.host.removeAttribute('data-dragging');
}

/** A closing overlay can disappear before a touch-generated click arrives.
 * Consume just this release, not the next independent tap or keyboard click.
 * The short-lived document capture survives removal of the optical rail. */
export function guardReleaseClick(doc:Document) {
  const view=doc.defaultView;
  if(!view)return;
  const clear=()=>{
    doc.removeEventListener('click',swallow,true);
    doc.removeEventListener('pointerdown',clear,true);
    view.clearTimeout(timer);
  };
  const swallow=(event:globalThis.MouseEvent)=>{
    if(event.detail===0)return;
    event.preventDefault();event.stopImmediatePropagation();clear();
  };
  const timer=view.setTimeout(clear,700);
  doc.addEventListener('click',swallow,true);
  doc.addEventListener('pointerdown',clear,true);
}

// PointerEvent coordinates are physical viewport pixels. Under page-wide CSS
// zoom WebKit can expose DOMRect in layout pixels, unlike Chromium. Detect
// that difference from measured geometry, not from the user agent.
export function lensViewportRect(host: HTMLElement) {
  const rect = host.getBoundingClientRect();
  const zoom = documentScale();
  const measured = rect.width / (host.offsetWidth || rect.width || 1);
  const factor = Math.abs(measured - 1) < Math.abs(measured - zoom) ? zoom : 1;
  return { left: rect.left * factor, top: rect.top * factor,
    right: rect.right * factor, bottom: rect.bottom * factor,
    width: rect.width * factor, height: rect.height * factor };
}

/** A single optical surface follows the pointer in layout pixels, regardless of CSS zoom.
 *  Native tap, keyboard click and scrolling outside a vertical active lens are unchanged.
 */
export function useLensDrag({
  selector, active, vertical = false, onSelect, onStart, surfaceRef,
}: {
  selector: string; active: string; vertical?: boolean;
  onSelect: (element: HTMLElement) => void; onStart?: () => void;
  /** Optional direct optical surface: one cached layout snapshot and rAF transform. */
  surfaceRef?: RefObject<HTMLElement|null>;
}) {
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const [preview, setPreview] = useState<{ element: HTMLElement; box: Box } | null>(null);
  const axis = vertical ? 'y' : 'x';
  const size = vertical ? 'h' : 'w';
  const cells = (host: HTMLElement, frame?: ReturnType<typeof layoutFrame>): Cell[] => Array.from(host.querySelectorAll<HTMLElement>(selector))
    .filter(element => !element.matches(':disabled,[aria-disabled="true"]'))
    .map(element => {
      const box = frame ? boxInFrame(element,frame) : { x: element.offsetLeft, y: element.offsetTop, w: element.offsetWidth, h: element.offsetHeight };
      return { element, box, center: box[axis] + box[size] / 2 };
    }).filter(row => row.box.w && row.box.h);
  const locate = (host: HTMLElement, client: number) => {
    const bounds = lensViewportRect(host);
    const factor = (vertical ? bounds.height / host.offsetHeight : bounds.width / host.offsetWidth) || 1;
    return (client - (vertical ? bounds.top : bounds.left)) / factor +
      (vertical ? host.scrollTop - host.clientTop : host.scrollLeft - host.clientLeft);
  };
  const positionInRows = (rows:Cell[], point:number) => {
    if (!rows.length) return null;
    const center = Math.max(rows[0].center, Math.min(rows[rows.length - 1].center,point));
    const next = rows.findIndex(row => row.center >= center);
    const upper = rows[Math.max(0, next)], lower = rows[Math.max(0, next - 1)];
    const fraction = upper.center === lower.center ? 0 : (center - lower.center) / (upper.center - lower.center);
    const lerp = (key: keyof Box) => lower.box[key] + (upper.box[key] - lower.box[key]) * fraction;
    const box = { x: lerp('x'), y: lerp('y'), w: lerp('w'), h: lerp('h') };
    return { element: (fraction > .5 ? upper : lower).element, box };
  };
  const directLocate = (direct:DirectMotion,client:number) =>
    (client-(vertical?direct.bounds.top:direct.bounds.left))/direct.scale+direct.scroll-direct.edge;
  const position = (event: PointerEvent<HTMLElement>, drag: Gesture) => {
    const client=vertical?event.clientY:event.clientX;
    return drag.direct
      ? positionInRows(drag.direct.rows,directLocate(drag.direct,client)-drag.offset)
      : positionInRows(cells(event.currentTarget).sort((a,b)=>a.center-b.center),locate(event.currentTarget,client)-drag.offset);
  };
  const paintDirect = (drag:Gesture) => {
    const direct=drag.direct;
    if(!direct||gesture.current!==drag||!direct.surface.isConnected)return;
    const next=positionInRows(direct.rows,directLocate(direct,direct.client)-drag.offset);
    if(!next)return;
    for(const [index,key] of (['x','y','w','h'] as const).entries()){
      // Identical row dimensions keep the optical map stable. The only
      // per-frame work is a compositor transform.
      if(!direct.painted||Math.abs(direct.painted[key]-next.box[key])>.05)
        direct.surface.style.setProperty(lensProperties[index],next.box[key]+'px');
    }
    direct.painted=next.box;
    if(direct.lastTarget!==next.element){
      direct.lastTarget=next.element;
      setPreview(next);
    }
  };
  const queuePaint = (drag:Gesture) => {
    const direct=drag.direct;
    if(!direct||direct.frame)return;
    direct.frame=requestAnimationFrame(()=>{
      direct.frame=0;paintDirect(drag);
    });
  };
  const finish = () => { releaseDirect(gesture.current?.direct); gesture.current = null; setPreview(null); };
  useEffect(()=>()=>{releaseDirect(gesture.current?.direct);gesture.current=null;},[]);
  const cancel = (event: PointerEvent<HTMLElement>) => {
    if (gesture.current?.id === event.pointerId) {
      if(gesture.current.moved){swallowClick.current=true;if(gesture.current.direct)guardReleaseClick(gesture.current.direct.host.ownerDocument);}
      finish();
    }
  };
  const style = preview && !surfaceRef ? ({
    '--ix': `${preview.box.x}px`, '--iy': `${preview.box.y}px`,
    '--iw': `${preview.box.w}px`, '--ih': `${preview.box.h}px`,
    '--side-drag-y': `${preview.box.y}px`,
  } as CSSProperties) : undefined;

  return {
    dragging: preview !== null, style, target: preview?.element ?? null,
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if(gesture.current)finish();
        swallowClick.current = false;
        const start = (event.target as Element).closest<HTMLElement>(selector);
        if (!start || !event.currentTarget.contains(start)) return;
        // A vertical swipe on another row may be a page/list scroll. Only the
        // selected optical surface captures the gesture on a touchscreen.
        if (vertical && event.pointerType === 'touch' && !start.matches(active)) return;
        const host=event.currentTarget, surface=surfaceRef?.current;
        const client=vertical?event.clientY:event.clientX;
        if(surface){
          // Measure once, before pointer motion begins, using the same
          // viewport coordinates for both row boxes and touch coordinates.
          const frame=layoutFrame(host);
          const rows=cells(host,frame).sort((a,b)=>a.center-b.center);
          const cell=rows.find(row=>row.element===start);
          if(!cell)return;
          const bounds=lensViewportRect(host);
          const direct:DirectMotion={host,surface,rows,bounds,
            scale:(vertical?bounds.height/host.offsetHeight:bounds.width/host.offsetWidth)||1,
            edge:vertical?host.clientTop:host.clientLeft,scroll:vertical?host.scrollTop:host.scrollLeft,
            client,frame:0};
          const drag:Gesture={id:event.pointerId,x:event.clientX,y:event.clientY,
            offset:directLocate(direct,client)-cell.center,moved:false,direct};
          gesture.current=drag;
          // Short panels can scroll their list without moving the page.
          // A viewport change invalidates the snapshot rather than guessing.
          const onScroll=()=>{direct.scroll=vertical?host.scrollTop:host.scrollLeft;if(drag.moved)queuePaint(drag);};
          const onResize=()=>{if(gesture.current===drag){if(drag.moved){swallowClick.current=true;guardReleaseClick(host.ownerDocument);}finish();}};
          host.addEventListener('scroll',onScroll,{passive:true});
          window.addEventListener('resize',onResize);
          window.visualViewport?.addEventListener('resize',onResize);
          window.visualViewport?.addEventListener('scroll',onResize);
          direct.cleanup=()=>{
            host.removeEventListener('scroll',onScroll);window.removeEventListener('resize',onResize);
            window.visualViewport?.removeEventListener('resize',onResize);
            window.visualViewport?.removeEventListener('scroll',onResize);
          };
        }else{
          const cell=cells(host).find(row=>row.element===start);
          if(!cell)return;
          gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,
            offset:locate(host,client)-cell.center,moved:false};
        }
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const drag = gesture.current;
        if (!drag || drag.id !== event.pointerId) return;
        const dx = Math.abs(event.clientX - drag.x), dy = Math.abs(event.clientY - drag.y);
        const delta = vertical ? dy : dx, cross = vertical ? dx : dy;
        if (!drag.moved) {
          if (cross > 8 && cross > delta) { if(drag.direct)swallowClick.current=true;finish(); return; }
          if (delta < 8) return;
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { finish(); return; }
          drag.moved = true;
          if(drag.direct)drag.direct.host.setAttribute('data-dragging','');
          onStart?.();
        }
        if(drag.direct){
          drag.direct.client=vertical?event.clientY:event.clientX;
          queuePaint(drag);
        }else setPreview(position(event, drag));
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => {
        const drag = gesture.current;
        if (!drag || drag.id !== event.pointerId) return;
        const bounds=drag.direct?.bounds??lensViewportRect(event.currentTarget);
        const inside=event.clientX>=bounds.left&&event.clientX<=bounds.right&&event.clientY>=bounds.top&&event.clientY<=bounds.bottom;
        // The last physical pointerup wins even if its scheduled animation
        // frame has not run yet. Clear the override before selecting.
        const choice=drag.moved&&inside?position(event,drag):null;
        finish();
        if(!drag.moved)return;
        swallowClick.current=true;
        if(drag.direct){
          event.preventDefault();
          guardReleaseClick(drag.direct.host.ownerDocument);
        }
        if(choice)onSelect(choice.element);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => {
        // Implicit touch capture transfers from the button to the rail.
        if (event.target === event.currentTarget) cancel(event);
      },
      onPointerLeave: () => { if (!gesture.current?.moved) finish(); },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (!swallowClick.current || event.detail === 0) return;
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
