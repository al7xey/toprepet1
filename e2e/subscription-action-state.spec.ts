import {expect, test} from '@playwright/test';

const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
for(const [role,product,plan,price] of [['student','plus','Plus',199],['tutor','pro','Pro',499]] as const) {
  test('Подписка '+plan+': явное оформление, действующий доступ и история без записи',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!loop.test(api)||!loop.test(baseURL??''),'Изолированный HTTP-клиент, синтетические ответы без платежных действий');
    let active=false, sales=true, reads=0, writes=0, fail=false;
    const validUntil=new Date(Date.now()+14*86400000).toISOString();
    await page.context().route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===baseURL)return route.continue();
      if(url.origin!==api)return route.abort();
      if(req.method()!=='GET'){ if(/practice|tutor\/pro|preview-orders/.test(url.pathname))writes++;return route.fulfill({status:204});}
      if(url.pathname==='/auth/me')return route.fulfill({json:{id:'local-'+role,name:'Проверка подписки',email:role+'@example.invalid',role,emailVerified:true,timezone:'Europe/Moscow',onboarded:true}});
      if(url.pathname==='/me/practice'||url.pathname==='/tutor/placement'){
        if(url.pathname!==(role==='tutor'?'/tutor/placement':'/me/practice')) throw new Error('Чужой тариф');
        reads++;
        if(fail)return route.fulfill({status:503,json:{message:'Временная ошибка'}});
        return route.fulfill({json:role==='student'?{revision:1,active,topic:'',topics:[],requests:[],preferred:'',paidEnd:active?validUntil:null,trialEnd:null,salesOpen:sales}:{mode:'free',visible:true,published:true,pro:{price,revision:1,tier:active?'paid':'free',paidUntil:active?validUntil:null,trialUntil:null,salesOpen:sales}}});
      }
      if(url.pathname===('/me/preview-orders/'+product+'/history'))return route.fulfill({json:{items:[{id:'00000000-0000-4000-8000-000000000001',createdAt:'2026-01-03T10:00:00Z',amount:price,status:'confirmed'}],hasNext:false}});
      if(url.pathname===('/me/preview-orders/'+product))return route.fulfill({status:204});
      if(url.pathname.startsWith('/me/preview-period-notices/'))return route.fulfill({json:{emailAllowed:false}});
      return route.fulfill({json:[]});
    });
    const main=page.getByRole('main');
    const card=page.getByRole('region',{name:role==='student'?'Ученику':'Репетитору',exact:true}).getByRole('article').last();
    await page.goto('/pricing/');
    await expect(card.getByRole('link',{name:'Оформить '+plan,exact:true})).toBeVisible();
    await card.getByRole('link',{name:'Оформить '+plan,exact:true}).click();
    await expect(main.getByRole('heading',{name:'Подписка',level:1})).toBeVisible();
    await expect(main.getByRole('button',{name:'Попробовать 30 дней',exact:true})).toBeVisible();
    // Opening the offer or checkout must not create even a test order.
    await main.getByRole('link',{name:'Оформить '+plan,exact:true}).click();
    await expect(main.getByRole('button',{name:'Тестовая покупка · '+price+' ₽'})).toBeVisible();
    await page.getByRole('link',{name:'К подписке',exact:true}).click();
    await expect(main.getByRole('heading',{name:'Подписка',level:1})).toBeVisible();
    await expect(main.getByRole('region',{name:'История заказов'}).getByRole('link')).toHaveCount(1);

    active=true;
    await page.goto('/pricing/');
    await expect(card.getByRole('link',{name:'Мой '+plan,exact:true})).toBeVisible();
    await expect(card.getByRole('link',{name:'Оформить '+plan,exact:true})).toHaveCount(0);
    await card.getByRole('link',{name:'Мой '+plan,exact:true}).click();
    await expect(main.getByText(/^Оплаченный доступ до /)).toBeVisible();
    await expect(main.getByRole('link',{name:'Продлить '+plan,exact:true})).toBeVisible();
    await expect(main.getByRole('link',{name:'Оформить '+plan,exact:true})).toHaveCount(0);
    await expect(main.getByRole('button',{name:'Попробовать 30 дней',exact:true})).toHaveCount(0);
    await expect(main.getByRole('region',{name:'История заказов'}).getByRole('link')).toHaveCount(1);
    if(process.env.SUB_ACTION_CAPTURE)await page.screenshot({path:process.env.SUB_ACTION_CAPTURE+'/'+test.info().project.name+'-'+plan+'-active.png',fullPage:true});

    active=false;sales=false;
    await page.goto('/pricing/');
    await expect(card.getByRole('link',{name:'Мой '+plan,exact:true})).toBeVisible();
    await card.getByRole('link',{name:'Мой '+plan,exact:true}).click();
    await expect(main.getByText('Новые покупки приостановлены.')).toBeVisible();
    await expect(main.getByRole('link',{name:'Оформить '+plan,exact:true})).toHaveCount(0);
    await expect(main.getByRole('link',{name:'Продлить '+plan,exact:true})).toHaveCount(0);
    fail=true;
    await page.goto('/pricing/');
    await expect(card.getByRole('link',{name:'Мой '+plan,exact:true})).toBeVisible();
    await expect(card.getByRole('link',{name:'Оформить '+plan,exact:true})).toHaveCount(0);
    expect(reads).toBeGreaterThanOrEqual(7);
    expect(writes).toBe(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
