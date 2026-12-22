import {expect,test} from '@playwright/test';import {login} from './helpers';
test('the pricing answer identifies the actual editor and its rate unit',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only.');test.setTimeout(180000);await login(page,'tutor','demo',60000);await page.goto('/help');
  const prompt=page.getByText('Как назначить цену?',{exact:true});await prompt.click();const answer=prompt.locator('..');
  await expect(answer).toContainText(process.env.UX_PHASE==='before'?'Вы сами задаёте цену занятия':'Сколько стоят занятия');await answer.scrollIntoViewIfNeeded();
  if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/tutor-price-how-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
  if(process.env.UX_PHASE==='before')return;await page.goto('/tutor/profile/edit?step=3');await expect(page.getByRole('heading',{name:'Сколько стоят занятия'})).toBeVisible({timeout:45000});await expect(page.getByRole('spinbutton',{name:'Цена за урок, ₽'})).toBeVisible();
});
