import {test, expect} from '@playwright/test';

test('registration documents are recognizable links at rest and preserve the draft',async({page},info)=>{
  test.setTimeout(150000); await page.goto('/signup');
  const email=page.getByRole('textbox',{name:'Почта',exact:true});await email.waitFor();
  await email.fill('demo@example.test');
  const links=page.locator('.p-auth-agreement-links a');await links.first().scrollIntoViewIfNeeded();
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/consent-after-'+info.project.name+'.png'});
  for(const name of ['Условия использования','Как используются данные']){
    const link=links.filter({hasText:name});await expect(link).toHaveCSS('text-decoration-line','underline');
    await expect(link).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    const opened=page.waitForEvent('popup');await link.click();const doc=await opened;await doc.waitForURL(/legal\/terms/);await doc.close();
    await expect(email).toHaveValue('demo@example.test');
    await expect(page.getByRole('checkbox')).not.toBeChecked();
  }
});
