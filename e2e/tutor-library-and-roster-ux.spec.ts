import {expect as baseExpect,test} from '@playwright/test';
import type {Page} from '@playwright/test';

const expect=baseExpect.configure({timeout:25_000});
const origin=process.env.E2E_API_URL;
const base=process.env.E2E_BASE_URL;
const previous=process.env.TUTOR_AUDIT_BASELINE==='1';
const capture=process.env.TUTOR_AUDIT_PROOF;
const date='2030-01-21T12:00:00Z';
const topics=['Квадратные уравнения','Орфография','Кислоты и основания'];
const materialBody=Array.from({length:12},(_,i)=>(i+1)+'. Разберите пример и объясните ход решения своими словами.').join('\n');
test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin??'')||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??''),'Изолированное локальное приложение с синтетическими данными');
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
async function fixture(page:Page){
  const drafts=topics.map((topic,i)=>({id:'draft-'+i,topic,kind:'plan',level:'8 класс',goal:'Проверить решение',body:materialBody,createdAt:date,updatedAt:date}));
  let deletes=0,failRead=false,expired=false,failPatch=true;
  const lesson={id:'lesson-check',kind:'intro',tutorId:'t-example',tutorName:'Преподаватель',studentId:'s-example',studentName:'Тестовый ученик',subject:'Математика',start:date,durationMin:30,status:'pending',price:0,tutorPrice:0,payment:'none'};
  await page.addInitScript(()=>localStorage.setItem('toprepet-cookie-consent-v1',JSON.stringify({version:1,choice:'necessary',at:Date.now()})));
  await page.route(url=>url.origin===origin,async r=>{
    const p=new URL(r.request().url()).pathname, method=r.request().method();
    const headers={'Access-Control-Allow-Origin':base!,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS'};
    const reply=(json:unknown,status=200)=>r.fulfill({status,headers,json});
    if(method==='OPTIONS')return r.fulfill({status:204,headers});
    if(p==='/auth/me')return reply({id:'t-user',tutorId:'t-example',name:'Учебный преподаватель',role:'tutor',email:'teacher@example.invalid',emailVerified:true,onboarded:true,timezone:'Europe/Moscow'});
    if(p==='/tutor/students')return reply(['Ирина','Василий','Алёна','Борис','Нина','Диана'].map((name,i)=>({id:'student-'+i,name,note:i===2?'Физика':'Математика',lessonsCount:i,nextLesson:i===2?'2030-01-21T12:00:00Z':null})));
    if(p==='/tutor/materials')return reply([{id:'long-local',title:'Памятка перед уроком',subject:'Математика',body:materialBody,createdAt:date},{id:'short-local',title:'План следующего урока',subject:'Математика',body:'Повторить правило',createdAt:date}]);
    if(p==='/tutor/pro-materials'&&method==='GET'){
      if(failRead){failRead=false;return reply({message:'Нет связи'},503);}
      return reply({available:true,canCreate:!expired,drafts});
    }
    if(p==='/tutor/pro-materials'&&method==='POST'){expired=true;return reply({message:'Доступ закончился',code:'pro_required'},403);}
    if(p.includes('/pro-materials/')&&method==='PATCH'){
      if(failPatch){failPatch=false;return reply({message:'Проверьте текст'},400);}
      const draft=drafts.find(d=>p.endsWith('/'+d.id))!;draft.body=String(r.request().postDataJSON().body).trim();return reply(draft);
    }
    if(p.includes('/pro-materials/')&&method==='DELETE'){deletes++;drafts.splice(drafts.findIndex(d=>p.endsWith('/'+d.id)),1);failRead=true;return reply({message:'Ответ потерян'},503);}
    if(p==='/lessons/lesson-check')return reply(lesson);
    if(p==='/me/lessons')return reply([lesson]);
    return reply([]);
  });
  const shot=async(tag:string)=>{if(capture)await page.screenshot({path:capture+'/'+(process.env.E2E_NEW_BROWSER??'chromium')+'-'+page.viewportSize()!.width+'-'+tag+'.png',animations:'disabled'});};
  return {shot,deletes:()=>deletes};
}

test('Ученики и материалы: найти человека и открыть длинный текст без стены карточек',async({page})=>{
  const {shot}=await fixture(page);
  await page.goto('/tutor/account');
  await page.locator('main a[href="/tutor/students"]').first().click();
  await expect(page.getByRole('heading',{name:'Ирина',exact:true})).toBeVisible();
  await shot('roster');
  if(!previous){
    const search=page.getByRole('searchbox',{name:'Поиск учеников'});
    await expect(page.getByRole('article').first()).toContainText('Алёна');
    await search.fill('физика');await expect(page.getByRole('article')).toHaveCount(1);await expect(page.getByRole('article')).toContainText('Алёна');
    await search.fill('алена');await expect(page.getByRole('article')).toHaveCount(1);await expect(page.getByRole('heading',{name:'Алёна'})).toBeVisible();
    await search.fill('нет имени');await expect(page.getByText('Ученики не найдены')).toBeVisible();
    await page.getByRole('button',{name:'Очистить'}).click();await expect(page.getByRole('article')).toHaveCount(6);
  }
  await page.getByRole('link',{name:'Материалы',exact:true}).first().click();
  const first=page.getByRole('heading',{name:'Памятка перед уроком'});
  await expect(first).toBeVisible();await first.scrollIntoViewIfNeeded();await shot('library');
  if(!previous){
    const body=page.getByText(materialBody,{exact:true});await expect(body).toBeHidden();
    await page.locator('summary').filter({hasText:'Текст материала'}).click();await expect(body).toBeVisible();
    await expect(page.getByText('Повторить правило',{exact:true})).toBeVisible();
    await expect(page.getByLabel('Текст материала',{exact:true})).toHaveAccessibleDescription(/будет виден ученикам/);
  }
});

test('Черновики Pro: свернутая библиотека, точное сохранение, безопасное удаление и копирование при окончании доступа',async({page})=>{
  const {shot,deletes}=await fixture(page);
  await page.goto('/tutor/materials');
  await page.getByRole('link',{name:'Конструктор материалов Pro'}).click();
  const shelf=page.getByRole('heading',{name:'Мои черновики'});await expect(shelf).toBeVisible();await shelf.scrollIntoViewIfNeeded();await shot('shelf');
  if(!previous){
    await expect(page.locator('textarea[id]:visible')).toHaveCount(2);
    await page.getByRole('button',{name:'Открыть текст'}).last().click();
  }
  const visibleDraft=page.getByLabel('Черновик',{exact:true}).last();
  await visibleDraft.fill('  Сверить решение  ');
  const card=visibleDraft.locator('xpath=ancestor::div[contains(@class,"trk-card")][1]');
  const save=card.getByRole('button',{name:'Сохранить',exact:true});
  await save.click();await expect(card.getByText('Проверьте текст')).toBeVisible();
  await visibleDraft.fill('  Проверьте ответ.  ');
  if(!previous)await expect(card.getByText('Проверьте текст')).toHaveCount(0);
  await save.click();
  if(!previous){await expect(visibleDraft).toHaveValue('Проверьте ответ.');await expect(save).toBeDisabled();}
  await card.getByRole('button',{name:'Удалить черновик'}).click();
  const modal=page.getByRole('dialog',{name:'Удалить черновик?'});await expect(modal).toBeVisible();await shot('delete');
  if(!previous){
    await expect(modal.getByText(/«Кислоты и основания»/)).toBeVisible();
    await modal.getByRole('button',{name:'Удалить',exact:true}).click();
    await expect(modal.getByRole('button',{name:'Проверить удаление'})).toBeVisible();
    await modal.getByRole('button',{name:'Проверить удаление'}).click();await expect(modal).toBeHidden();expect(deletes()).toBe(1);
    await expect(page.getByRole('heading',{name:'Орфография',exact:true})).toBeFocused();
  }else await modal.getByRole('button',{name:'Не сейчас'}).click();
  await page.getByLabel('Тема',{exact:true}).fill('Дроби');
  await page.getByLabel('Уровень',{exact:true}).fill('6 класс');
  await page.getByLabel('Цель занятия',{exact:true}).fill('Сложить дроби');
  await page.getByRole('button',{name:'Создать черновик'}).click();
  await expect(page.getByText(/Доступ Pro закончился/)).toBeVisible();
  if(!previous){const topic=page.getByLabel('Тема',{exact:true});await expect(topic).toBeEnabled();await expect(topic).toHaveAttribute('readonly','');await topic.focus();await expect(topic).toBeFocused();await expect(topic).toHaveValue('Дроби');}
});

test('Отказ: длинная причина остается в редакторе без заведомо неверной отправки',async({page})=>{
  const {shot}=await fixture(page);await page.goto('/tutor/lessons/lesson-check');
  await page.getByRole('button',{name:'Отклонить',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Другое'}).click();
  const field=dialog.getByRole('textbox');await field.fill('А'.repeat(1001));
  await shot('decline');
  if(!previous){await expect(field).toHaveAttribute('aria-invalid','true');await expect(dialog.getByRole('button',{name:'Отклонить',exact:true})).toBeDisabled();
    await field.fill('А'.repeat(999)+'🙂');await expect(dialog.getByRole('button',{name:'Отклонить',exact:true})).toBeEnabled();}
});
