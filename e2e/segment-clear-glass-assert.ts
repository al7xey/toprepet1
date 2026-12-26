import {expect, type Locator} from '@playwright/test';

export async function expectClearSegment(rail:Locator,lens:Locator) {
  const material = (layer:Locator) => layer.evaluate(el=>{
    const css=getComputedStyle(el);
    const ctx=document.createElement('canvas').getContext('2d')!;
    const rgba=(text:string)=>{
      ctx.clearRect(0,0,1,1);ctx.fillStyle=text;ctx.fillRect(0,0,1,1);
      return Array.from(ctx.getImageData(0,0,1,1).data);
    };
    return {
      stops:[...css.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map(m=>rgba(m[0])),
      border:rgba(css.borderTopColor),
      width:parseFloat(css.borderTopWidth),
      shadow:css.boxShadow, 
    };
  });
  const r=await material(rail),l=await material(lens);
  for(const [style,min,max] of [[r,.15,.4],[l,.4,.7]] as const) {
    expect(style.stops.length).toBeGreaterThanOrEqual(2);
    for(const [red,green,blue,a] of style.stops) {
      expect(Math.min(red,green,blue)).toBeGreaterThanOrEqual(245);
      expect(Math.max(red,green,blue)-Math.min(red,green,blue)).toBeLessThanOrEqual(10);
      expect(a/255).toBeGreaterThan(min);
      expect(a/255).toBeLessThan(max);
    }
    expect(style.shadow).toBe('none');
    expect(style.width).toBeLessThanOrEqual(1);
    expect(style.border[3]/255).toBeLessThan(.25);
  }
  expect(Math.min(...l.stops.map(s=>s[3]))).toBeGreaterThan(Math.max(...r.stops.map(s=>s[3])));
  // Lens and its rail each transmit what is behind them. Composite the
  // translucent stops over a representative pale page wash to verify that
  // the rail never turns gray and the selected lens is lighter, not darker.
  const blend=(stops:number[][],base:number[])=>stops.map(([r,g,b,a])=>
    [r,g,b].map((v,i)=>v*a/255+base[i]*(1-a/255)));
  const base=[224,235,247];
  const railOverWash=blend(r.stops,base);
  const lensOverRail=blend(l.stops,railOverWash[0]);
  expect(railOverWash.every(p=>p.every((v,i)=>v>=base[i]))).toBe(true);
  expect(lensOverRail.every(p=>p.every((v,i)=>v>=railOverWash[0][i]))).toBe(true);
}
