import {expect, test} from '@playwright/test';
import type {TutorProfileDraft} from '../frontend/src/new-design/api/types';
import {ACCOUNTS,login,expectNoHorizontalScroll} from './helpers';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440]){
  test(`Опубликованная и изменённая анкеты различимы до и после модерации на ${width}px`, async({page,request,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??'')||process.env.E2E_OWNER_RECRUITMENT!=='1','Только синтетическая локальная Pro анкета');
    const headers={Origin:baseURL!};
    await page.setViewportSize({width,height:width===390?844:900});await login(page,'tutor');
    const initial=await (await page.request.get(api+'/tutor/profile')).json() as TutorProfileDraft & {editingVersionState?:string|null};
    expect(initial.status).toBe('published');
    const publicPath=api+'/tutors/'+initial.slug;
    const publicInitial=await (await request.get(publicPath)).json();
    const candidate='Новая анкета по грамматике '+width;
    const corrected='Улучшенная анкета по грамматике '+width;
    const reason='Уточните описание программы занятий.';
    const patch=async (headline:string)=>{
      const response=await page.request.patch(api+'/tutor/profile',{headers,data:{headline}});expect(response.status()).toBe(200);return response.json();
    };
    const write=await patch(candidate);
    expect(write.status).toBe('published');expect(write.headline).toBe(candidate);
    expect.soft(write.editingVersionState).toBe('pending');
    const beforePublic=await (await request.get(publicPath)).json();
    expect(beforePublic.headline).toBe(publicInitial.headline);expect(beforePublic).not.toHaveProperty('editingVersionState');
    await page.goto('/tutor/profile');
    const preview=page.locator('.p-owner-preview');
    await expect(preview.getByText(candidate,{exact:true})).toBeVisible();
    if(process.env.VERSION_CAPTURE)await page.screenshot({path:process.env.VERSION_CAPTURE+'-pending-'+width+'.png'});
    await expect.soft(page.getByText('Изменения на проверке',{exact:true})).toBeVisible({timeout:2000});
    await expect.soft(page.getByText('Публичная версия пока не изменилась.',{exact:true})).toBeVisible({timeout:2000});
    expect((await request.post(api+'/auth/login',{headers,data:{email:ACCOUNTS.admin,password:'demo'}})).status()).toBe(200);
    const moderate=async (approve:boolean)=>{
      const queue=await (await request.get(api+'/admin/profiles')).json();
      const target=queue.find((item:{tutorId:string})=>item.tutorId===initial.slug);
      expect(target.decisionRevision).toBeTruthy();
      const response=await request.post(api+'/admin/profiles/'+initial.slug,{headers,data:{approve,note:approve?'':reason,expectedSubmittedAt:target.submittedAt,expectedDecisionRevision:target.decisionRevision}});expect(response.status()).toBe(200);return response.json();
    };
    const rejected=await moderate(false);expect(rejected.status).toBe('published');expect(rejected.headline).toBe(candidate);
    expect.soft(rejected.editingVersionState).toBe('rejected');
    expect((await (await request.get(publicPath)).json()).headline).toBe(publicInitial.headline);
    await page.reload();await expect(preview.getByText(candidate,{exact:true})).toBeVisible();
    if(process.env.VERSION_CAPTURE)await page.screenshot({path:process.env.VERSION_CAPTURE+'-rejected-'+width+'.png'});
    await expect.soft(page.getByText('Изменения не одобрены',{exact:true})).toBeVisible({timeout:2000});
    await expect.soft(page.getByText(reason,{exact:true})).toBeVisible({timeout:2000});
    await page.getByRole('link',{name:'Редактировать анкету',exact:true}).click();
    await expect(page.getByRole('heading',{name:'О себе',exact:true})).toBeVisible();
    await expect.soft(page.getByText(reason,{exact:true})).toBeVisible({timeout:2000});
    const finish = await page.context().newPage();
    try {
      await finish.goto('/tutor/profile/edit?step=5');
      await finish.getByRole('button',{name:'Сохранить анкету',exact:true}).click();
      await expect(finish.getByText('Изменения не отправлены. Внесите исправления.',{exact:true})).toBeVisible();
      await expect(finish).toHaveURL(/step=5/);
      expect((await (await finish.request.get(api+'/tutor/profile')).json()).editingVersionState).toBe('rejected');
    } finally { await finish.close(); }
    const nextVersion=await patch(corrected);expect.soft(nextVersion.editingVersionState).toBe('pending');
    const approved=await moderate(true);expect(approved.status).toBe('published');expect(approved.headline).toBe(corrected);
    expect.soft(approved.editingVersionState).toBeNull();
    await page.goto('/tutor/profile');await expect(preview.getByText(corrected,{exact:true})).toBeVisible();
    await expect(page.getByText('Изменения на проверке',{exact:true})).toHaveCount(0);
    await expect(page.getByText('Изменения не одобрены',{exact:true})).toHaveCount(0);
    const publicApproved=await (await request.get(publicPath)).json();
    expect(publicApproved.headline).toBe(corrected);expect(publicApproved).not.toHaveProperty('editingVersionState');
    await expectNoHorizontalScroll(page);
  });
}
