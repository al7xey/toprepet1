import {expect,test} from '@playwright/test';

const loopback=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [1440,768,390])test('Публичные короткие фильтры: компактный размер '+width,async({page,baseURL,browserName})=>{
 test.skip(!loopback.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Public static demo only');
 const height=width===1440?900:width===768?1024:844;
 await page.setViewportSize({width,height});
 await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 await page.goto('/teachers/');
 await expect(page.getByRole('region',{name:'Преподаватели',exact:true})).toHaveAttribute('aria-busy','false');
 await expect(page.locator('.trh-catalog-summary output')).toContainText(/\d+\s+репетитор/);
 await page.evaluate(()=>document.fonts.ready);
 const measure=async (panel:import('@playwright/test').Locator)=>panel.evaluate(el=>{
  const head=el.querySelector('.trh-fpage-head')!,body=el.querySelector('.trh-fpage-body')!,foot=el.querySelector('.trh-fpage-foot')!;
  const bounds=el.getBoundingClientRect(),hr=head.getBoundingClientRect(),br=body.getBoundingClientRect(),fr=foot.getBoundingClientRect();
  const last=body.lastElementChild!.getBoundingClientRect();
  return {height:bounds.height,top:bounds.top,bottom:bounds.bottom,bodyHeight:br.height,blank:br.bottom-last.bottom,
   footerHeight:fr.height,bodyScroll:body.scrollHeight-body.clientHeight,
   bodyFits:body.scrollWidth<=body.clientWidth+1,rowsSeparate:hr.bottom<=br.top+1&&br.bottom<=fr.top+1};
 });
 const panels=[['Фильтры','Фильтры'],['Цена','Цена'],['Предмет','Предмет'],['Сортировка:','Сортировка']] as const;
 let fullHeight=0;
 for(const [label,name] of panels){
  const button=label==='Сортировка:'?page.getByRole('button',{name:/Сортировка:/}):page.getByRole('button',{name:label,exact:true});
  await button.click();
  const panel=page.getByRole('dialog',{name,exact:true});
  await expect(panel).toBeVisible();
  if(name==='Цена'||name==='Фильтры') await expect(panel.getByText('Загружаем цены…',{exact:true})).toHaveCount(0);
  const g=await measure(panel);
  const close=panel.getByRole('button',{name:'Закрыть фильтры',exact:true});
  await expect(close).toBeInViewport({ratio:1});
  await expect(panel.locator('.trh-fpage-foot button').last()).toBeInViewport({ratio:1});
  console.log('public panel',width,name,JSON.stringify(g));
  if(process.env.CATALOG_PANEL_PROOF) await page.screenshot({path:process.env.CATALOG_PANEL_PROOF+'-'+width+'-'+['Фильтры','Цена','Предмет','Сортировка'].indexOf(name)+'-'+browserName+'.png',animations:'disabled'});
  expect(g.top).toBeGreaterThanOrEqual(0);
  expect(g.bottom).toBeLessThanOrEqual(height+1);
  expect(g.bodyFits&&g.rowsSeparate).toBe(true);
  if(name==='Фильтры'){
   fullHeight=g.height;
   await panel.getByRole('button',{name:'Все предметы',exact:true}).click();
   const allSubjects=page.getByRole('dialog',{name:'Предмет',exact:true});
   await expect(allSubjects.locator('.trh-subject-choices')).toBeVisible();
   await expect(allSubjects.getByRole('button',{name:'Назад к фильтрам'})).toBeInViewport({ratio:1});
   await expect(allSubjects.locator('.trh-fpage-foot button').last()).toBeInViewport({ratio:1});
   if(width===768)expect(Math.abs((await measure(allSubjects)).height-fullHeight)).toBeLessThanOrEqual(1);
   await allSubjects.getByRole('button',{name:'Назад к фильтрам'}).click();
   await expect(panel).toBeVisible();
  }else if(width===768){
   expect(g.height).toBeLessThan(fullHeight-150);
   expect(g.blank).toBeLessThan(72);
   expect(g.bodyScroll).toBeLessThanOrEqual(1);
   expect(g.footerHeight).toBeLessThanOrEqual(80);
  }
  await close.click();
  await expect(panel).toBeHidden();
 }
});
