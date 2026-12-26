import {expect,type Locator} from '@playwright/test';

export async function lightGlass(surface:Locator) {
  await expect(surface).toBeVisible();
  await expect(surface).toHaveCSS('box-shadow','none');
  // Normal mode: light translucent material with one fine neutral boundary
  // where needed. Distinguish the idle boundary from a thick dark pointer
  // outline. Keyboard and system high contrast are tested separately.
  const material=await surface.evaluate(node=>{
    const css=getComputedStyle(node), ctx=document.createElement('canvas').getContext('2d')!;
    const rgba=(text:string)=>{
      ctx.clearRect(0,0,1,1);ctx.fillStyle=text;ctx.fillRect(0,0,1,1);
      return Array.from(ctx.getImageData(0,0,1,1).data);
    };
    const gradient=[...css.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map(m=>rgba(m[0]));
    const darkEdge=['Top','Right','Bottom','Left'].some(side=>{
      const width=parseFloat(css.getPropertyValue('border-'+side.toLowerCase()+'-width'));
      const style=css.getPropertyValue('border-'+side.toLowerCase()+'-style');
      const [r,g,b,a]=rgba(css.getPropertyValue('border-'+side.toLowerCase()+'-color'));
      const onWhite=[r,g,b].map(v=>v*(a/255)+255*(1-a/255));
      const neutral=Math.max(r,g,b)-Math.min(r,g,b)<24;
      return width>1.1&&style!=='none'&&a>20 || width>0&&style!=='none'&&a>20&&(!neutral||Math.min(...onWhite)<100);
    });
    const darkOutline=css.outlineStyle!=='none'&&parseFloat(css.outlineWidth)>0;
    const fieldRim=css.getPropertyValue('--field-rim-ink').trim();
    const rimColor=fieldRim?rgba(fieldRim):null;
    const fieldWidth=parseFloat(css.getPropertyValue('--field-rim-width'));
    const darkFieldRim=!!rimColor&&rimColor[3]>20&&(
      fieldWidth>1.1 || Math.max(...rimColor.slice(0,3))-Math.min(...rimColor.slice(0,3))>=24 ||
      Math.min(...rimColor.slice(0,3).map(v=>v*(rimColor[3]/255)+255*(1-rimColor[3]/255)))<100
    );
    const luminance=gradient.map(([r,g,b,a])=>(.2126*r+.7152*g+.0722*b)*(a/255)+220*(1-a/255));
    return {gradient,darkEdge,darkOutline,darkFieldRim,boxShadow:css.boxShadow,lightness:luminance.reduce((s,n)=>s+n,0)/luminance.length};
  });
  expect(material.darkEdge,'no thick or strongly dark idle edge').toBe(false);
  expect(material.darkOutline,'no outline in the normal pointer state').toBe(false);
  expect(material.darkFieldRim,'single fine neutral idle inset rim on the shared field').toBe(false);
  expect(material.boxShadow).toBe('none');
  expect(material.gradient.length).toBeGreaterThanOrEqual(2);
  expect(material.gradient.every(([r,g,b,a])=>Math.min(r,g,b)>=175&&a>50&&a<253)).toBe(true);
  expect(material.gradient.some(([, , ,a])=>a>=128)).toBe(true);
  return material.lightness;
}
