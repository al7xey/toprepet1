import { expect,test } from '@playwright/test';
import { login } from './helpers';

for(const role of ['student','tutor'] as const) test(role+' lesson cards share the same neutral material at rest and under the pointer',async({page},info)=>{
  test.setTimeout(180000); await login(page,role,'demo',60000);
  await page.goto(role==='student'?'/me/lessons':'/tutor/lessons');
  const card=page.locator('.lesson.trk-lesson').first(); await expect(card).toBeVisible({timeout:60000});
  const read=()=>card.evaluate(e=>{ const s=getComputedStyle(e); return [s.backgroundColor,s.backgroundImage,s.boxShadow,s.borderTopWidth,s.transform];});
  const rest=await read();
  if (info.project.name==='desktop') { await card.hover(); await page.waitForTimeout(500); }
  const hover=await read();
  console.log('lesson-card',role,info.project.name,JSON.stringify({rest,hover}));
  if(process.env.UX_PHASE!=='before') {
    expect(rest[2]+hover[2]).not.toMatch(/240, 226, 216|242, 106, 46/);
    expect(rest[1]).toContain('gradient');
    expect(hover.slice(0,4)).toEqual(rest.slice(0,4));
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/lesson-material-'+role+'-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
});
