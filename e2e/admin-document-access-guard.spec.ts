import {expect, test} from '@playwright/test';
import {login} from './helpers';

for(const width of [390,1440]) test('Закрытая очередь документов не показывает файл и решения '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await page.setViewportSize({width,height:width===390?844:900});
  await login(page,'admin');
  let status=200;
  await page.route(api+'/admin/documents',r=>r.fulfill({status,json:status===200?{items:[{
    id:'sample-local',title:'Учебный диплом — синтетический файл',tutorName:'Репетитор стенда',status:'checking',revision:4,downloadUrl:api+'/sample-file-do-not-open',
  }],nextCursor:null}:{message:'Временная ошибка проверки доступа'}}));
  await page.goto('/admin/documents');
  const title=page.getByRole('heading',{name:'Учебный диплом — синтетический файл'});
  const refresh=page.getByRole('button',{name:'Обновить очередь',exact:true});
  await expect(title).toBeVisible();
  status=503;await refresh.click();
  const retry=page.getByRole('button',{name:'Повторить',exact:true});
  await expect(retry).toBeVisible();
  status=403;await retry.click();
  await expect(page.getByRole('alert')).toBeVisible();
  if(process.env.ADMIN_DOC_CAPTURE) await page.screenshot({path:process.env.ADMIN_DOC_CAPTURE+'-'+width+'.png'});
  await expect(title).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Скачать документ'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Подтвердить документ'})).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('link',{name:'На главную'})).toBeVisible();
});
