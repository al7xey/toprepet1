import { expect,test } from '@playwright/test';
import { login,expectNoHorizontalScroll } from './helpers';
import type { TutorDocument } from '../frontend/src/new-design/api/types';
const pdf=(version: number)=>({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n% Synthetic '+version+'\n%%EOF')});
for (const width of [390,1440]) test('Утерянные подтверждения изменения документа сверяются по актуальному списку '+width,async({page,browser,browserName,baseURL})=>{
  const api=process.env.E2E_API_URL,local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическим PDF');
  const adminContext=await browser.newContext({baseURL});
  try {
    for(const context of [page.context(),adminContext]) await context.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    const admin=await adminContext.newPage();
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
    await page.goto('/tutor/documents');
    const title='Тест документа '+width;
    await page.getByLabel('Название документа (необязательно)').fill(title);
    await page.getByLabel('Загрузить документ',{exact:true}).setInputFiles(pdf(1));
    const card=page.locator('.trk-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
    await expect(card.getByText('На проверке',{exact:true})).toBeVisible();
    const list=async()=>await (await page.request.get(api+'/tutor/documents')).json() as TutorDocument[];
    const doc=(await list()).find(d=>d.title===title)!;expect(doc).toBeTruthy();
    await login(admin,'admin');await admin.goto('/admin/documents');
    const adminCard=admin.locator('.trk-card').filter({hasText:title});
    await adminCard.getByRole('button',{name:'Отклонить документ'}).click();
    await adminCard.getByLabel('Причина отклонения').selectOption('unreadable');
    await adminCard.getByRole('button',{name:'Отклонить и сообщить'}).click();
    await expect(adminCard.getByText('Отклонён',{exact:true})).toBeVisible();
    await page.reload();await expect(card.getByText('Отклонён',{exact:true})).toBeVisible();
    let replacements=0,deletions=0;
    await page.route(api+'/tutor/documents/'+doc.id+'/replace',async r=>{
      expect(r.request().method()).toBe('POST');
      expect(r.request().headers()['content-type']).toContain('multipart/form-data');
      replacements++;
      // WPE WebKit's interception drops multipart file bytes when route.fetch
      // replays a browser request. Inject the same synthetic server mutation
      // through the cookie-sharing request context; document-replacement.spec
      // separately verifies the real browser upload and exact PDF bytes.
      const result=browserName==='webkit'
        ? await page.request.post(r.request().url(),{multipart:{file:pdf(2)},headers:{Origin:baseURL!}})
        : await r.fetch();
      expect(result.status()).toBe(200);
      return r.fulfill({status:503,json:{message:'Ответ сервера потерян'}});
    });
    await card.locator('input[type=file]').setInputFiles(pdf(2));
    await expect.poll(async()=> (await list()).find(d=>d.id===doc.id)?.revision).toBe(doc.revision+1);
    await expect(card.getByText('На проверке',{exact:true}).or(card.getByRole('alert'))).toBeVisible();
    if(process.env.DOCUMENT_DELIVERY_CAPTURE)await page.screenshot({path:process.env.DOCUMENT_DELIVERY_CAPTURE+'-replace-'+width+'.png'});
    await expect(card.getByText('На проверке',{exact:true})).toBeVisible();expect(replacements).toBe(1);
    await page.route(api+'/tutor/documents/'+doc.id,async r=>{
      if(r.request().method()!=='DELETE')return r.continue();
      deletions++;if(width===390||deletions>1){const result=await r.fetch();expect(result.status()).toBe(204);}
      return width===1440&&deletions>1?r.fulfill({status:204}):r.fulfill({status:503,json:{message:'Ответ сервера потерян'}});
    });
    await card.getByRole('button',{name:'Удалить документ'}).click();
    const dialog=page.getByRole('dialog',{name:'Удалить документ?'});
    await dialog.getByRole('button',{name:'Удалить',exact:true}).click();
    if(width===1440){
      await expect(dialog.getByRole('alert')).toBeVisible();expect(deletions).toBe(1);
      await expect(card).toBeVisible();await dialog.getByRole('button',{name:'Удалить',exact:true}).click();
    }
    await expect(dialog).toHaveCount(0);await expect(card).toHaveCount(0);
    expect((await list()).some(d=>d.id===doc.id)).toBe(false);expect(deletions).toBe(width===390?1:2);
    if(process.env.DOCUMENT_DELIVERY_CAPTURE)await page.screenshot({path:process.env.DOCUMENT_DELIVERY_CAPTURE+'-delete-'+width+'.png'});
    await expectNoHorizontalScroll(page);
  }finally{await adminContext.close()}
});
