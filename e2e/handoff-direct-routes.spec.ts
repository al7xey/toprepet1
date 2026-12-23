import {expect,test} from '@playwright/test';
import protectedPaths from './handoff-protected-paths';
const shape=(value:string)=>value.replace(/\/$/,'')||'/';
test('Гостевые прямые ссылки в кабинеты и старые адреса сохраняют назначение без циклов',async({page,baseURL})=>{
 test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!baseURL?.startsWith('http://127.0.0.1:'),'Отдельный локальный стенд');test.setTimeout(150_000);
 for(const url of protectedPaths){
   await test.step(url,async()=>{
     const direct=await page.context().newPage();
     try {
     await direct.goto(url);await expect.poll(()=>shape(new URL(direct.url()).pathname)).toBe('/login');
     const next=new URL(direct.url()).searchParams.get('next');expect(shape(next??'')).toBe(shape(url));
     await expect(direct.getByRole('heading',{name:'Вход',exact:true})).toBeVisible();
     } finally { await direct.close(); }
   });
 }
 for(const [old,target] of Object.entries({'/lessons':'/teachers','/contact':'/help','/free-intro':'/teachers?intro=1','/direction/math':'/teachers','/for-tutors':'/for-repetitor','/teacher/example':'/teachers/example'})){
   await page.goto(old);await expect.poll(()=>{const u=new URL(page.url());return shape(u.pathname)+u.search;}).toBe(target);
 }
 for(const [old,target] of Object.entries({'/admin':'/admin/disputes','/me/payments':'/me/lessons'})){
   await page.goto(old);await expect.poll(()=>new URL(page.url()).searchParams.get('next')).toBe(target);
 }
});
