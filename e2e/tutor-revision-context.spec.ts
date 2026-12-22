import { expect,test } from '@playwright/test';
import { login } from './helpers';

test('Причина доработки доступна в мастере только для скрытой анкеты', async({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Только вымышленные локальные данные');
  await login(page,'tutor');
  const note='Укажите, с какими классами вы занимаетесь.';
  for(const status of ['hidden','review','published']){
    await page.evaluate(({status,note})=>{
      const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
      const id=s.users.find((u:{id:string})=>u.id===s.sessionUserId).tutorId;
      Object.assign(s.profiles[id],{status,moderationNote:note});
      s.tutors.find((t:{id:string})=>t.id===id).status=status;
      localStorage.setItem(key,JSON.stringify(s));
    },{status,note});
    await page.goto('/tutor/profile/edit?step=3');
    await expect(page.getByRole('heading',{name:'Сколько стоят занятия'})).toBeVisible();
    const reason=page.getByText(note,{exact:true});
    if(status==='hidden'){
      await expect(reason).toBeVisible();
      await page.getByText('Что исправить',{exact:true}).click();
      await expect(reason).toBeHidden();
    }else await expect(reason).toHaveCount(0);
  }
});
