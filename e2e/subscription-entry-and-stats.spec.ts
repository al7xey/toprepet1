import {expect,test} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {login,expectNoHorizontalScroll} from './helpers';
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const loop=(url?:string)=>/^http:\/\/127\.0\.0\.1:\d+$/.test(url??'');
test.describe.configure({mode:'serial'});
for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  test(`Результаты, пробный доступ и переход к Pro · ${viewport.width}px`,async({page,browser,baseURL},info)=>{
    const api=process.env.E2E_API_URL, stage=process.env.E2E_SUBSCRIPTION_STAGE, python=process.env.E2E_SUBSCRIPTION_PYTHON;
    test.skip(info.project.name!=='desktop'||!loop(baseURL)||!loop(api)||!stage||!python||!existsSync(path.join(stage??'', 'toprepet-local-preview.sqlite3')),'Отдельная база с синтетическими участниками, без платежного провайдера');
    await page.setViewportSize(viewport);
    await page.context().route('**/*',route=>[baseURL,api].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
    await login(page,'tutor');
    await page.goto('/tutor/profile/stats');
    const stats=page.getByRole('region',{name:'Диалоги за 30 дней'});
    await expect(stats.getByRole('heading')).toHaveText('Недостаточно данных за 30 дней');
    await expect(stats).toContainText('Полных 30 дней истории ещё нет.');
    if(process.env.SUBSCRIPTION_SHOTS) await page.screenshot({path:process.env.SUBSCRIPTION_SHOTS+'/statistics-after-'+viewport.width+'.png',fullPage:true});
    const setAge=(days:number)=>execFileSync(python!,[path.resolve('backend/manage.py'),'shell','-c',
      "from django.conf import settings; from datetime import timedelta; from django.utils import timezone; from tutors.models import Tutor; assert settings.PRO_SANDBOX; Tutor.objects.filter(user__email='ekaterina@toprepet.ru').update(created_at=timezone.now()-timedelta(days="+days+"))"],{cwd:stage,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3'}});
    try{
      setAge(31);
      await page.reload();
      await expect(stats.getByRole('heading')).toHaveText('Новые диалоги за 30 дней: 0');
      await expect(stats).not.toContainText('Полных 30 дней истории ещё нет.');
      if(process.env.SUBSCRIPTION_SHOTS&&viewport.width===1440) await page.screenshot({path:process.env.SUBSCRIPTION_SHOTS+'/statistics-measured-zero.png',fullPage:true});
    }finally{setAge(0);}
    await page.goto('/tutor/pro-materials');
    const pro=page.getByRole('link',{name:'Перейти к Pro',exact:true});
    await expect(pro).toBeVisible();
    const proSize=await pro.boundingBox();
    const proCard=await pro.locator('..').boundingBox();
    expect(proSize!.height).toBeGreaterThanOrEqual(43.9);
    if(viewport.width===1440) expect(proSize!.width).toBeLessThan(proCard!.width*0.65);
    else expect(proSize!.width).toBeGreaterThan(proCard!.width*0.8);
    if(process.env.SUBSCRIPTION_SHOTS) await page.screenshot({path:process.env.SUBSCRIPTION_SHOTS+'/pro-materials-after-'+viewport.width+'.png',fullPage:true});
    await page.goto('/tutor/requests?view=mine');
    await page.getByRole('link',{name:'Перейти к Pro',exact:true}).click();
    await expect(page).toHaveURL(/\/account\/subscription\?product=pro&from=requests&view=mine$/);
    await expect(page.getByRole('heading',{name:/Pro · 499 ₽ за 30 дней/})).toBeVisible();
    const back=page.getByRole('link',{name:'К заявкам',exact:true});
    await expect(back).toHaveAttribute('href','/tutor/requests?view=mine');
    if(process.env.SUBSCRIPTION_SHOTS) await page.screenshot({path:process.env.SUBSCRIPTION_SHOTS+'/requests-pro-after-'+viewport.width+'.png',fullPage:true});
    await page.reload();
    await back.click();
    await expect(page).toHaveURL(/\/tutor\/requests\?view=mine$/);
    await expect(page.getByRole('tab',{name:/Мои отклики/})).toHaveAttribute('aria-selected','true');
    await expectNoHorizontalScroll(page);
    const student=await browser.newContext({baseURL,viewport});
    try {
      await student.route('**/*',route=>[baseURL,api].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
      const p=await student.newPage();
      await login(p,'student');
      await p.goto('/me/practice');
      await expect(p.getByText('30 дней бесплатно, без карты и автосписаний.',{exact:true})).toBeVisible();
      const trial=p.getByRole('button',{name:'Попробовать Plus',exact:true});
      const btn=await trial.boundingBox(), group=await trial.locator('..').boundingBox();
      expect(btn!.height).toBeGreaterThanOrEqual(43.9);
      if(viewport.width===390) expect(btn!.width).toBeGreaterThanOrEqual(group!.width-1);
      else expect(btn!.width).toBeLessThan(group!.width*0.65);
      await expectNoHorizontalScroll(p);
      if(process.env.SUBSCRIPTION_SHOTS) await p.screenshot({path:process.env.SUBSCRIPTION_SHOTS+'/plus-practice-after-'+viewport.width+'.png',fullPage:true});
    }finally{await student.close();}
  });
}
