import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit') test.use({browserName:'webkit'});
const local=(url?:string)=>/^http:\/\/127\.0\.0\.1:\d+$/.test(url??'');
test.describe.configure({mode:'serial'});
for(const viewport of [{width:320,height:568},{width:390,height:844},{width:1440,height:900}]){
  test(`Анкета владельца и подтвержденный режим набора · ${viewport.width}px`,async({page,baseURL,context},info)=>{
    test.skip(info.project.name!=='desktop'||!local(baseURL)||!local(process.env.E2E_API_URL)||process.env.E2E_OWNER_RECRUITMENT!=='1','Нужен настоящий отдельный Django с синтетической опубликованной анкетой');
    await context.route('**/*',route=>[baseURL,process.env.E2E_API_URL].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
    await page.setViewportSize(viewport);
    await login(page,'tutor');
    await page.goto('/tutor/profile');
    const edit=page.getByRole('link',{name:'Редактировать анкету',exact:true});
    const owner=page.locator('.p-owner-visibility');
    await expect(owner.getByText('Видна ученикам',{exact:true})).toBeVisible();
    await expect(edit).toHaveClass(/btn-primary/);
    await expect(edit).toHaveAttribute('href','/tutor/profile/edit');
    const actions=owner.locator('.p-owner-actions');
    await expect(actions.getByRole('link',{name:'Результаты размещения'})).toHaveAttribute('href','/tutor/profile/stats');
    await expect(actions.getByRole('link',{name:'Открыть как ученик'})).toBeVisible();
    expect((await edit.boundingBox())!.y).toBeLessThan((await actions.boundingBox())!.y);
    await expectNoHorizontalScroll(page);
    await edit.click();
    await expect(page).toHaveURL(/\/tutor\/profile\/edit/);
    await page.goto('/tutor/profile');
    await page.getByRole('button',{name:'Скрыть анкету',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Скрыть анкету',exact:true}).click();
    await expect(owner.getByText('Показ приостановлен',{exact:true})).toBeVisible();
    await expect(owner.getByRole('link',{name:'Открыть как ученик'})).toHaveCount(0);
    await owner.getByRole('button',{name:'Возобновить показ'}).click();
    await expect(owner.getByRole('link',{name:'Открыть как ученик'})).toBeVisible();
    await page.getByRole('link',{name:'Размещение',exact:true}).click();
    const group=page.getByRole('group',{name:'Режим набора учеников'});
    const catalog=group.getByRole('button',{name:'В каталоге',exact:true});
    const link=group.getByRole('button',{name:'По ссылке',exact:true});
    const closed=group.getByRole('button',{name:'Набор закрыт',exact:true});
    await expect(catalog).toHaveAttribute('aria-pressed','true');
    const geometry=await group.getByRole('button').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};}));
    expect(Math.max(...geometry.map(r=>r.y))-Math.min(...geometry.map(r=>r.y))).toBeLessThanOrEqual(1);
    expect(geometry.every(r=>r.w>=43.9&&r.h>=43.9)).toBeTruthy();
    expect(Math.max(...geometry.map(r=>r.w))-Math.min(...geometry.map(r=>r.w))).toBeLessThanOrEqual(1);
    if(viewport.width===390){
      const endpoint=process.env.E2E_API_URL+'/tutor/pro';
      let calls=0, release!:()=>void;
      const gate=new Promise<void>(resolve=>{release=resolve;});
      await page.route(endpoint,async route=>{
        if(route.request().method()==='POST'){calls++; await gate;}
        await route.continue();
      });
      try{
        await link.press('Enter');
        await expect.poll(()=>calls).toBe(1);
        await expect(catalog).toHaveAttribute('aria-pressed','true');
        await expect(closed).toBeDisabled();
        await closed.evaluate((element:HTMLButtonElement)=>element.click());
        expect(calls).toBe(1);
      }finally{
        release();
      }
      await expect(link).toHaveAttribute('aria-pressed','true');
      await page.unroute(endpoint);
    }else{
      await link.press('Enter');
      await expect(link).toHaveAttribute('aria-pressed','true');
    }
    await expect(page.getByText(/Написать могут получатели откликов/)).toBeVisible();
    await page.reload();
    await expect(link).toHaveAttribute('aria-pressed','true');
    await closed.click();
    await expect(closed).toHaveAttribute('aria-pressed','true');
    await expect(page.getByLabel('Напомнить о наборе (МСК)')).toBeVisible();
    await expect(page.getByText(/Новые записи и отклики недоступны/)).toBeVisible();
    await page.reload();
    await expect(closed).toHaveAttribute('aria-pressed','true');
    await catalog.click();
    await expect(catalog).toHaveAttribute('aria-pressed','true');
    await page.reload();
    await expect(catalog).toHaveAttribute('aria-pressed','true');
    await expectNoHorizontalScroll(page);
  });
}
