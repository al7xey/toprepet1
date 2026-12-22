import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('closed dispute displays one named decision, retaining the timeline',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only.');
  test.setTimeout(180000); await login(page,'student','demo',60000);
  const resolution='Поддержка изучила обращение и переписку. Участники договорились перенести занятие на другой день. Дату нового занятия согласуйте с преподавателем в переписке.';
  await page.evaluate(resolution=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.disputes.push({id:'qa-decision',lessonId:'l-1',reason:'Перенос занятия',text:'Занятие не состоялось в назначенное время.',status:'resolved_refund',createdAt:'2026-12-19T10:00:00Z',tutorReply:null,resolution}); localStorage.setItem(key,JSON.stringify(s));},resolution);
  await page.goto('/me/disputes/qa-decision');
  const decision=page.getByText(resolution,{exact:true});
  await expect(decision).toHaveCount(process.env.UX_PHASE==='before'?2:1,{timeout:45000});
  if(process.env.UX_PHASE!=='before') await expect(page.getByRole('heading',{name:'Решение поддержки'})).toBeVisible();
  await expect(page.getByText('Решение принято',{exact:true})).toBeVisible();
  await decision.first().scrollIntoViewIfNeeded();
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/dispute-decision-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
});
