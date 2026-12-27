import { expect,test } from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.TUTOR_REPLY_WEBKIT==='1')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Isolated synthetic demo');

test('Отклик: одна полноширинная отправка и защищенное закрытие черновика',async({page})=>{
 await login(page,'tutor');await page.goto('/tutor/requests');
 const button=page.getByRole('button',{name:'Откликнуться',exact:true}).first();
 const responses=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).responses.length);
 const old=await responses();
 await button.click();
 const modal=page.getByRole('dialog',{name:'Отклик на заявку'});
 await expect(modal).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(modal).toHaveCSS('background-image','none');
 const footer=modal.locator('.trk-form-actions'), send=footer.getByRole('button',{name:'Отправить',exact:true});
 const close=modal.getByRole('button',{name:'Закрыть',exact:true});
 await expect(footer.getByRole('button')).toHaveCount(1);
 await expect(close).toHaveCount(1);
 await expect(send).toBeInViewport();
 const b=await send.boundingBox(),f=await footer.boundingBox();expect(Math.abs(b!.width-f!.width)).toBeLessThan(3);
 const message=modal.getByLabel('Сообщение ученику');
 const draft='Помогу разобраться со сложной темой.';
 await message.fill(draft);
 await close.click();
 const confirm=page.getByRole('dialog',{name:'Закрыть отклик?'});
 await expect(confirm).toBeVisible();
 await expect(confirm).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(confirm).toHaveCSS('background-image','none');
 await confirm.getByRole('button',{name:'Не сейчас',exact:true}).click();
 await expect(confirm).toHaveCount(0);await expect(message).toHaveValue(draft);
 await page.keyboard.press('Escape');
 await expect(confirm).toBeVisible();
 await confirm.getByRole('button',{name:'Закрыть без сохранения',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(button).toBeFocused();
 expect(await responses()).toBe(old);
 await button.click();
 await expect(message).toBeEmpty();
 await close.click();
 await expect(modal).toHaveCount(0);
 await expect(confirm).toHaveCount(0);
 await expectNoHorizontalScroll(page);
});

test('Ученик: подтверждение снятия заявки на белом листе, X не снимает заявку',async({page})=>{
 await login(page,'student');await page.goto('/me/requests/r-1');
 const open=page.getByRole('button',{name:'Снять с публикации',exact:true});
 await open.click();
 const modal=page.getByRole('dialog',{name:'Снять заявку с публикации?'});
 await expect(modal).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(modal).toHaveCSS('background-image','none');
 await expect(modal.getByRole('button',{name:'Снять',exact:true})).toBeEnabled();
 await modal.getByRole('button',{name:'Закрыть',exact:true}).click();
 await expect(modal).toHaveCount(0);await expect(open).toBeFocused();
 await expect(open).toBeEnabled();await expectNoHorizontalScroll(page);
});
