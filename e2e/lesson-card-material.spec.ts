import { expect,test } from '@playwright/test';
import { login } from './helpers';

for(const role of ['student','tutor'] as const) test(role+' lesson cards share the same neutral material at rest and under the pointer',async({page},info)=>{
  test.setTimeout(180000); await login(page,role,'demo',60000);
  await page.goto(role==='student'?'/me/lessons':'/tutor/lessons');
  const card=page.locator('.lesson.trk-lesson').first(); await expect(card).toBeVisible({timeout:60000});
  const read=()=>card.evaluate(e=>{ const s=getComputedStyle(e); return [s.backgroundColor,s.backgroundImage,s.boxShadow,s.borderTopWidth,s.transform,s.backdropFilter || s.getPropertyValue('-webkit-backdrop-filter'),s.borderTopColor];});
  const rest=await read();
  if (info.project.name==='desktop') { await card.hover(); await page.waitForTimeout(500); }
  const hover=await read();
  console.log('lesson-card',role,info.project.name,JSON.stringify({rest,hover}));
  if(process.env.UX_PHASE!=='before') {
    expect(rest[2]+hover[2]).not.toMatch(/240, 226, 216|242, 106, 46/);
    expect(rest[0]).toBe('rgb(255, 255, 255)');
    expect(rest[1]).toBe('none');
    expect(rest[5]).toBe('none');expect(hover[5]).toBe('none');
    // Matte white card still has a visible edge, whether border or inset rim.
    expect(parseFloat(rest[3])>=1 || /inset/.test(rest[2])).toBe(true);
    expect(hover.slice(0,4)).toEqual(rest.slice(0,4));
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/lesson-material-'+role+'-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
});
