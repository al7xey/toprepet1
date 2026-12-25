import {expect,type Locator} from '@playwright/test';

export async function lightGlass(surface:Locator) {
  await expect(surface).toBeVisible();
  await expect(surface).toHaveCSS('box-shadow','none');
  // Normal mode: white-tinted translucent material, not a dark outline.
  // Borders may be absent or a light reflection; their physical width is not
  // the user-visible contract. Keyboard/system high contrast are tested separately.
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
      return width>0&&style!=='none'&&a>20&&Math.min(r,g,b)<175;
    });
    const darkOutline=css.outlineStyle!=='none'&&parseFloat(css.outlineWidth)>0;
    const fieldRim=css.getPropertyValue('--field-rim-ink').trim();
    const rimColor=fieldRim?rgba(fieldRim):null;
    const darkFieldRim=!!rimColor&&rimColor[3]>20&&Math.min(...rimColor.slice(0,3))<175;
    const luminance=gradient.map(([r,g,b,a])=>(.2126*r+.7152*g+.0722*b)*(a/255)+220*(1-a/255));
    return {gradient,darkEdge,darkOutline,darkFieldRim,boxShadow:css.boxShadow,lightness:luminance.reduce((s,n)=>s+n,0)/luminance.length};
  });
  expect(material.darkEdge,'no persistent dark edge').toBe(false);
  expect(material.darkOutline,'no outline in the normal pointer state').toBe(false);
  expect(material.darkFieldRim,'no dark idle inset rim on the shared field').toBe(false);
  expect(material.boxShadow).toBe('none');
  expect(material.gradient.length).toBeGreaterThanOrEqual(2);
  expect(material.gradient.every(([r,g,b,a])=>Math.min(r,g,b)>=175&&a>50&&a<253)).toBe(true);
  expect(material.gradient.some(([, , ,a])=>a>=128)).toBe(true);
  return material.lightness;
}
