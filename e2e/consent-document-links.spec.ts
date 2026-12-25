import {test, expect} from '@playwright/test';

test('registration: one aligned consent line, independent from opening the document',async({page},info)=>{
  await page.goto('/signup');
  const email=page.getByRole('textbox',{name:'Почта',exact:true});
  await email.fill('demo@example.test');
  const row=page.locator('.p-auth-agreement-line');
  const link=row.getByRole('link',{name:'Читать правила регистрации',exact:true});
  const consent=row.getByRole('checkbox',{name:'Принимаю правила регистрации',exact:true});
  await link.scrollIntoViewIfNeeded();
  await expect(row.getByRole('link')).toHaveCount(1);
  await expect(row.getByRole('button')).toHaveCount(0);
  await expect(link).toHaveCSS('text-decoration-line','underline');
  await expect(link).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const geometry=await row.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const [mark,text,doc]=['.trk-check > i','.trk-check > span','a'].map(s=>el.querySelector(s)!.getBoundingClientRect());
    return {inBounds:mark.left>=rect.left-1 && mark.top>=rect.top && doc.right<=rect.right+1,
      aligned: Math.abs(mark.top+mark.height/2-text.top-text.height/2)<2 && Math.abs(mark.top+mark.height/2-doc.top-doc.height/2)<2,
      overlap:text.right>doc.left+1};
  });
  expect(geometry).toEqual({inBounds:true,aligned:true,overlap:false});
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/consent-after-'+info.project.name+'.png'});
  const [doc]=await Promise.all([page.waitForEvent('popup'),link.click()]);
  await expect(doc).toHaveURL(/legal\/terms\/#registration-data$/);
  await expect(doc.getByRole('heading',{name:'Данные регистрации'})).toBeVisible();
  await doc.close();
  await expect(email).toHaveValue('demo@example.test');
  await expect(consent).not.toBeChecked();
  await row.getByText('Принимаю правила регистрации',{exact:true}).click();
  await expect(consent).toBeChecked();
  await consent.press('Space');await expect(consent).not.toBeChecked();
});
