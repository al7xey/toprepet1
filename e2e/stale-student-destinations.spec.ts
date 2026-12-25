import {expect, test} from '@playwright/test';
import {login} from './helpers';

test('stale lesson and tutor chat offer a usable destination, not repeated reloads',async({page},info)=>{
  test.setTimeout(120000);
  await login(page,'student');
  for(const [key,path,title,action,to] of [
    ['stale-chat','/me/chats/new?tutor=previous-demo-listing','Переписка недоступна','К каталогу','/teachers'],
    ['stale-lesson','/me/lessons/removed-demo-lesson','Урок недоступен','К моим урокам','/me/lessons']
  ]){
    await page.goto(path);
    const alert=page.getByRole('alert').filter({has:page.getByRole('heading',{name:title})});await alert.waitFor();
    await expect(alert.getByRole('button',{name:'Повторить'})).toHaveCount(0);
    if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/'+key+'-after-'+info.project.name+'.png'});
    await alert.getByRole('link',{name:action}).click();
    await expect.poll(()=>new URL(page.url()).pathname.replace(/\/$/,'')).toBe(to);
    await expect(page.getByRole('heading',{name:to==='/teachers'?'Репетиторы':'Мои уроки',exact:true,level:1})).toBeVisible();
  }
});
