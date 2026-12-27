import {test, expect} from '@playwright/test';

const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const orderId='00000000-0000-4000-8000-000000000001';
for(const [role,product,plan,price] of [['student','plus','Plus',199],['tutor','pro','Pro',499]] as const) {
  test('Каноническая подписка '+plan+': независимая история, точный заказ и восстановление',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!loop.test(api)||!loop.test(baseURL??''),'Изолированный HTTP-клиент, синтетические ответы без платежных действий');
    let unavailable=false,latest:'confirmed'|'pending'|'cancelled'|null='confirmed',specific:'confirmed'|'pending'|'cancelled'|null='confirmed',writes=0;
    const order=(status:string)=>({id:orderId,product,amount:490,currency:'RUB',status,receiptStatus:status==='confirmed'?'delivered':'none',receipt:status==='confirmed'?'synthetic-receipt':null,until:'2026-01-03T10:00:00Z',createdAt:'2026-01-03T10:00:00Z'});
    await page.context().route('**/*',r=>{
      const req=r.request(),url=new URL(req.url());
      if(url.origin===baseURL)return r.continue();
      if(url.origin!==api)return r.abort();
      if(req.method()!=='GET'){if(/preview-orders|practice|tutor\/pro/.test(url.pathname))writes++;return r.fulfill({status:204});}
      if(url.pathname==='/auth/me')return r.fulfill({json:{id:'local-'+role,name:'Учебный профиль',email:'synthetic@example.invalid',role,emailVerified:true,timezone:'Asia/Vladivostok',onboarded:true}});
      if(url.pathname==='/me/practice'||url.pathname==='/tutor/placement'){
        if(unavailable)return r.fulfill({status:503,json:{message:'Временная ошибка'}});
        return r.fulfill({json:role==='student'?{revision:1,active:false,topic:'',topics:[],requests:[],preferred:'',paidEnd:null,trialEnd:null,salesOpen:true}:{mode:'free',visible:true,published:true,pro:{price,revision:1,tier:'free',paidUntil:null,trialUntil:null,salesOpen:true}}});
      }
      if(url.pathname===('/me/preview-orders/'+product+'/history'))return r.fulfill({json:{items:[order('confirmed')],hasNext:false}});
      if(url.pathname===('/me/preview-orders/'+product)){
        const status=url.searchParams.has('order')?specific:latest;
        return status?r.fulfill({json:order(status)}):r.fulfill({status:204});
      }
      if(url.pathname.startsWith('/me/preview-period-notices/'))return r.fulfill({json:{emailAllowed:false}});
      return r.fulfill({json:[]});
    });
    const main=page.getByRole('main'),sub='/account/subscription?product='+product,checkout='/checkout?product='+product,exact='/checkout/'+orderId+'?product='+product;
    await page.goto(checkout);
    await expect(main.getByRole('button',{name:'Создать заказ · '+price+' ₽',exact:true})).toBeVisible();
    await expect(main.getByText('Тестовый заказ подтверждён',{exact:true})).toHaveCount(0);
    await expect(main.getByRole('button',{name:'Проверить тестовый возврат'})).toHaveCount(0);
    latest='pending';specific='pending';
    await page.goto(sub);
    await expect(main.getByRole('link',{name:'Продолжить оформление'})).toHaveAttribute('href',exact);
    await main.getByRole('link',{name:'Продолжить оформление'}).click();
    await expect(page).toHaveURL(exact);
    await expect(main.getByRole('button',{name:'Подтвердить тестовую покупку'})).toBeVisible();
    await page.goto(checkout);
    await expect(page).toHaveURL(exact);
    latest='confirmed';specific='confirmed';unavailable=true;
    await page.goto(sub);
    await expect(main.getByText('Не удалось загрузить условия',{exact:true})).toBeVisible();
    const history=main.getByRole('region',{name:'История заказов'});
    await expect(history.getByRole('link')).toContainText('20:00');
    await expect(history.getByRole('link')).toHaveAccessibleName(/Чек доставлен/);
    await history.getByRole('link').click();
    await expect(page).toHaveURL(exact);
    await expect(main.getByText('Тестовый заказ подтверждён',{exact:true})).toBeVisible();
    await expect(main.getByRole('button',{name:'Проверить тестовый возврат'})).toHaveCount(0);
    unavailable=false;specific=null;
    await page.goto(exact);
    await expect(main.getByText('Этот заказ недоступен.',{exact:false})).toBeVisible();
    await expect(main.getByRole('button',{name:/Создать заказ/})).toHaveCount(0);
    expect(writes).toBe(0);
  });
}
