import { expect,test } from '@playwright/test';
import {login} from './helpers';

for(const role of ['student','tutor'] as const) test(role+' rescheduling prioritizes confirmation without moving actions after selection',async({page},info)=>{
 test.setTimeout(180000); await login(page,role,'demo',60000);
 await page.goto((role==='student'?'/me':'/tutor')+'/lessons/l-1');
 await page.getByRole('button',{name:role==='student'?'Перенести':'Предложить перенос',exact:true}).click();
 const modal=page.getByRole('dialog'), primary=modal.getByRole('button',{name:'Предложить это время'}), close=modal.getByRole('button',{name:'Закрыть',exact:true}).last();
 const slot=modal.locator('.slot:enabled').first();await slot.waitFor();
 const before=await primary.boundingBox();await slot.click();await expect(primary).toBeEnabled();
 const a=await primary.boundingBox(),b=await close.boundingBox();
 if(info.project.name==='phone'){expect(a!.y+a!.height).toBeLessThanOrEqual(b!.y+1);expect(Math.abs(a!.width-b!.width)).toBeLessThan(2);}
 else {expect(b!.x+b!.width).toBeLessThanOrEqual(a!.x+1);expect(Math.abs(a!.y-b!.y)).toBeLessThan(2);}
 expect(Math.abs(a!.height-before!.height)).toBeLessThan(2);
 if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/move-actions-'+role+'-after-'+info.project.name+'.png'});
 await close.click();await expect(modal).toHaveCount(0);
});
