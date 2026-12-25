import {expect, test} from '@playwright/test';
import type {ProMaterialDraft} from '../frontend/src/new-design/api/types';
import {login} from './helpers';

for (const width of [390,1440]) test('Созданный учебный черновик сразу открыт для чтения '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''),'Только временный локальный Django, не вызываем внешний ИИ');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await page.setViewportSize({width,height:width===390?844:900});
  await login(page,'tutor');
  const draft:ProMaterialDraft={id:'local-sample-draft',kind:'plan',topic:'Дроби',level:'6 класс',goal:'Сокращать дроби',body:'План занятия: сравнить дроби и решить три примера.',createdAt:'2026-01-01T10:00:00Z',updatedAt:'2026-01-01T10:00:00Z'};
  let writes=0, saved:ProMaterialDraft[]=[];
  await page.route(api+'/tutor/pro-materials',async r=>{
    if(r.request().method()==='POST'){
      expect(r.request().postDataJSON()).toMatchObject({kind:draft.kind,topic:draft.topic,level:draft.level,goal:draft.goal});
      writes++; saved=[draft]; return r.fulfill({status:201,json:draft});
    }
    return r.fulfill({json:{available:true,canCreate:true,drafts:saved}});
  });
  await page.goto('/tutor/pro-materials');
  await expect(page.getByLabel('Тема',{exact:true})).toBeVisible();
  if(process.env.PRO_DRAFT_CAPTURE) await page.screenshot({path:process.env.PRO_DRAFT_CAPTURE+'-editor-'+width+'.png'});
  await page.getByLabel('Тема',{exact:true}).fill(draft.topic);
  await page.getByLabel('Уровень',{exact:true}).fill(draft.level);
  await page.getByLabel('Цель занятия',{exact:true}).fill(draft.goal);
  await page.getByRole('button',{name:'Создать черновик'}).click();
  const heading=page.getByRole('heading',{name:draft.topic,exact:true});
  await expect(heading).toBeVisible();
  await expect(page.getByLabel('Черновик',{exact:true})).toHaveValue(draft.body);
  if(process.env.PRO_DRAFT_CAPTURE) await page.screenshot({path:process.env.PRO_DRAFT_CAPTURE+'-'+width+'.png'});
  await expect(heading).toBeInViewport({ratio:1});
  if(width===1440){const fields=await Promise.all(['Вид материала','Тема','Уровень'].map(name=>page.getByLabel(name,{exact:true}).boundingBox()));expect(Math.max(...fields.map(f=>f!.y))-Math.min(...fields.map(f=>f!.y))).toBeLessThan(2);}
  await expect(page.getByLabel('Черновик',{exact:true})).toBeInViewport({ratio:0.3});
  expect(writes).toBe(1);
});
