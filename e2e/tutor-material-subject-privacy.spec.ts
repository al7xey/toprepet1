import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
const host=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test('Публичный предмет материала не разрешает контакт и сохраняет черновик '+width,async({page,baseURL})=>{
 const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');await page.setViewportSize({width,height:width===1440?900:844});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/materials');
 const title='Проверочный предмет '+width,subject='local-audit@example.invalid',body='Синтетическое упражнение';const titleField=page.getByRole('textbox',{name:'Название',exact:true}),subjectField=page.getByRole('textbox',{name:'Предмет (необязательно)',exact:true}),bodyField=page.getByRole('textbox',{name:'Текст материала',exact:true});await titleField.fill(title);await subjectField.fill(subject);await bodyField.fill(body);await page.getByRole('button',{name:'Добавить в анкету',exact:true}).click();
 const error=page.getByRole('alert').filter({hasText:'Телефоны, ссылки и мессенджеры в публичных материалах запрещены.'});await expect(error).toBeVisible();await expect(titleField).toHaveValue(title);await expect(subjectField).toHaveValue(subject);await expect(bodyField).toHaveValue(body);
 if(process.env.MATERIAL_SUBJECT_CAPTURE)await page.screenshot({path:process.env.MATERIAL_SUBJECT_CAPTURE+'-'+width+'.png'});
 const publicList=api+'/tutors/ekaterina-morozova/materials';const read=async()=>await(await page.request.get(publicList)).json() as {title:string;subject:string}[];
 expect((await read()).some(m=>m.title===title)).toBe(false);await subjectField.fill('Английский язык');await page.getByRole('button',{name:'Добавить в анкету',exact:true}).click();await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();expect((await read()).find(m=>m.title===title)?.subject).toBe('Английский язык');await expectNoHorizontalScroll(page);
});
