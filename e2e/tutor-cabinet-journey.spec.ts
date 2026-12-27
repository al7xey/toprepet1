import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
for(const width of [320,390,1440])test('Профиль репетитора: доступ Pro, рабочая лента и возврат в календарь '+width,async({page,baseURL})=>{
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Только локальная статическая сборка');
  await page.setViewportSize({width,height:width===320?640:width===390?844:900});
  const proof=process.env.TUTOR_CABINET_PROOF;
  const shot=async(name:string)=>{if(proof)await page.screenshot({path:proof+'/'+name+'-'+width+'.png',animations:'disabled'});};
  await login(page,'tutor');
  await page.goto('/tutor/account');
  const main=page.getByRole('main');
  const feed=width<761 ? page.locator('nav.trk-tabbar').getByRole('link',{name:'Заявки',exact:true}) : main.getByRole('link',{name:'Найти учеников',exact:true});
  await expect(feed).toBeVisible();
  if(width===320) {
    const email=main.locator('.trk-profile-contact .muted');
    const lines=await email.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);return range.getClientRects().length;});
    expect(lines).toBe(1);
  }
  await shot('account');
  const access=main.getByRole('link',{name:'Доступ и чеки',exact:true});
  await access.scrollIntoViewIfNeeded();
  await shot('access');
  await expect(access).toHaveAccessibleDescription(/Pro/);
  await expect(access).toHaveAttribute('href','/account/subscription?product=pro');
  await access.click();
  await expect(page.getByRole('heading',{name:'Доступ и чеки',level:1})).toBeVisible();
  await page.getByRole('link',{name:'Назад в профиль'}).click();
  await feed.click();
  await expect(main.getByRole('heading',{level:1})).toBeVisible();
  await expect(main.getByRole('article').first()).toBeVisible();
  await shot('requests');
  const feedUrl=new URL(page.url()).pathname;
  await page.goto('/tutor/schedule');
  const appointment=main.locator('.trk-tt-item').first();
  await expect(appointment).toBeVisible();
  await appointment.click();
  await expect(main.locator('time[data-lesson-start]')).toBeVisible();
  await shot('lesson');
  await main.getByRole('link',{name:'К расписанию'}).click();
  await expect(main.getByRole('heading',{level:1})).toBeVisible();
  await expect(appointment).toBeVisible();
  await shot('return');
  await expectNoHorizontalScroll(page);
  expect(feedUrl).toBe('/tutor/requests');
  await expect(page).toHaveURL('/tutor/schedule');
  await expect(appointment).toBeVisible();
});

test('Профиль читает статус Pro без заказа; добровольно включенный тестовый срок заменяет предложение',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(process.env.TUTOR_CABINET_DJANGO!=='1'||!local.test(api??'')||!local.test(baseURL??''),'Только одноразовый Django с локальным пробным периодом');
  await login(page,'tutor');
  const orders:string[]=[];
  page.on('request',req=>{if(req.method()==='POST'&&req.url().includes('/preview-orders/'))orders.push(req.url());});
  await page.goto('/tutor/account');
  const access=page.getByRole('main').getByRole('link',{name:'Доступ и чеки',exact:true});
  await expect(access).toHaveAccessibleDescription(/499 ₽ за 30 дней.*Отклики/);
  if(process.env.TUTOR_CABINET_PROOF) await page.screenshot({path:process.env.TUTOR_CABINET_PROOF+'/free-to-pro.png',fullPage:true});
  await access.click();
  const trial=page.getByRole('button',{name:'Попробовать 30 дней'});
  await trial.click();
  await expect(page.getByText(/^Пробный доступ до/)).toBeVisible();
  await page.getByRole('link',{name:'Назад в профиль'}).click();
  await expect(access).toHaveAccessibleDescription(/Пробный Pro до .*МСК/);
  if(process.env.TUTOR_CABINET_PROOF) await page.screenshot({path:process.env.TUTOR_CABINET_PROOF+'/active-trial.png',fullPage:true});
  expect(orders).toEqual([]);
});
