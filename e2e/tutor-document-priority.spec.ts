import {expect, test} from '@playwright/test';
import {login} from './helpers';

for (const [width,height] of [[390,844],[1440,900]]) {
  test('Документы: сначала файл, который нужно исправить, '+width, async({page,baseURL})=>{
    test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
    await page.setViewportSize({width,height});
    await login(page,'tutor');
    await page.evaluate(()=>{
      const k='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(k)!);
      const id=s.users.find((u:{id:string})=>u.id===s.sessionUserId).tutorId;
      s.documents[id]=[
        {id:'sample-doc-approved', title:'Подтвержденный диплом', revision:1, status:'approved'},
        {id:'sample-doc-rejected', title:'Сертификат — нужна замена', revision:1, status:'rejected',rejectionReason:'unreadable'},
      ];
      localStorage.setItem(k,JSON.stringify(s));
    });
    await page.goto('/tutor/documents');
    const card=page.locator('.trk-card').filter({has:page.getByRole('heading',{name:'Сертификат — нужна замена'})});
    const rejected=card.getByText('Заменить документ',{exact:true});
    const title=page.getByLabel('Название документа (необязательно)');
    await expect(rejected).toBeVisible();
    if(process.env.DOC_ORDER_CAPTURE) await page.screenshot({path:process.env.DOC_ORDER_CAPTURE+'-'+width+'.png'});
    await expect(rejected).toBeInViewport({ratio:1});
    expect((await card.boundingBox())!.y).toBeLessThan((await page.getByRole('heading',{name:'Подтвержденный диплом'}).boundingBox())!.y);
    const add=page.getByRole('button',{name:'Добавить документ',exact:true});
    await add.click();
    await expect(title).toBeFocused();
    await title.fill('Новый документ');
    await page.getByLabel('Загрузить документ',{exact:true}).setInputFiles({name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')});
    await expect(page.locator('.wr-records').getByRole('heading',{name:'Новый документ'})).toBeVisible();
    await expect(card).toContainText('Отклонён');
  });
}
