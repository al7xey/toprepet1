import {expect,test} from '@playwright/test';import {ASSISTANT_MESSAGE_LIMIT as max} from '../frontend/src/new-design/lib/request-limits';
test('a guest can shorten a complete pasted question without silently losing its last line',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only. Never submits a question.');
  test.setTimeout(180000);await page.goto('/assistant');const input=page.getByRole('textbox',{name:'Сообщение помощнику'});const submit=page.getByRole('button',{name:'Отправить сообщение'});
  const ending=' Что нужно доказать?', full='а'.repeat(max)+ending;await input.fill(full);
  if(process.env.UX_PHASE==='before'){await expect(input).toHaveValue(full.slice(0,max));await expect(submit).toBeEnabled();}
  else {await expect(input).toHaveValue(full);await expect(submit).toBeDisabled();await expect(input).toHaveAccessibleDescription(new RegExp(String(max+ending.length)+' / '+max));await input.press('Enter');await expect(input).toHaveValue(full);}
  if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/guest-long-question-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
  if(process.env.UX_PHASE!=='before'){const valid='🧮'.repeat(max-1)+'?';await input.fill(valid);await expect(input).toHaveValue(valid);await expect(submit).toBeEnabled();}
});
