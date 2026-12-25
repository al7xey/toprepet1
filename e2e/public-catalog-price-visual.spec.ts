import {expect,test} from '@playwright/test';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [1440,768,390])test('Иерархия цены карточки каталога '+width,async({page,baseURL})=>{
 test.skip(!local.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Public static demo only');
 await page.setViewportSize({width,height:width===1440?900:width===768?1024:844});
 await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 await page.goto('/teachers/');await expect(page.getByRole('heading',{name:'Репетиторы',exact:true})).toBeVisible();
 await expect(page.getByRole('region',{name:'Преподаватели',exact:true})).toHaveAttribute('aria-busy','false');
 await expect(page.locator('.trh-catalog-summary output')).toContainText(/\d+\s+репетитор/);
 const card=page.locator('.tutor-card--sketch').first();await expect(card).toBeVisible();await page.evaluate(()=>document.fonts.ready);
 const price=card.locator('.trh-price');await expect(price).toBeVisible();
 const g=await price.evaluate(el=>{
  const amount=document.createRange(),text=[...el.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent?.trim());
  if(!text)throw new Error('No price amount text');amount.selectNode(text);
  const a=amount.getBoundingClientRect(),d=el.querySelector('small')!.getBoundingClientRect();
  const footer=el.closest('.tutor-card-footer')!.getBoundingClientRect();
  return {amount:[a.left,a.top,a.right,a.bottom],duration:[d.left,d.top,d.right,d.bottom],footer:footer.height,style:getComputedStyle(el).flexDirection};
 });
 // Both the rate and its time unit must stay inside the card at every width.
 expect(g.amount[2]).toBeLessThanOrEqual(await card.evaluate(el=>el.getBoundingClientRect().right));
 expect(g.duration[2]).toBeLessThanOrEqual(await card.evaluate(el=>el.getBoundingClientRect().right));
 console.log('price',width,JSON.stringify(g));
 if(process.env.CATALOG_PRICE_CAPTURE)await page.screenshot({path:process.env.CATALOG_PRICE_CAPTURE+'-'+width+'.png'});
 expect(g.style).toBe(width>=600?'column':'row');
 if(width>=600){
  expect(g.duration[1]).toBeGreaterThanOrEqual(g.amount[3]-1);
  expect(Math.abs(g.duration[2]-g.amount[2])).toBeLessThan(2);
 }
 else expect(Math.abs(g.duration[1]-g.amount[1])).toBeLessThan(12);
});
