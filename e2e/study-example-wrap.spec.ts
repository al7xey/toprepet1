import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const width of [320,390]) {
  test(`пример процентов читается по шагам и целым формулам на ${width}px`,async ({page,baseURL},info)=>{
    test.skip(info.project.name !== 'phone' || Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальная библиотека разборов на узком экране');
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin?route.continue():route.abort());
    await page.setViewportSize({width,height:844});
    await page.goto('/learn/math/percent/');
    const prose=page.getByRole('article').locator('.p-study-text');
    await prose.waitFor({state:'visible'});
    await page.evaluate(()=>document.fonts.ready);
    if(process.env.TOPREPET_STUDY_PROOF){
      await page.screenshot({path:`${process.env.TOPREPET_STUDY_PROOF}-${width}-page.png`,animations:'disabled'});
      await prose.locator('..').screenshot({path:`${process.env.TOPREPET_STUDY_PROOF}-${width}-example.png`,animations:'disabled'});
    }
    const proof=await prose.evaluate(el=>{
      const content=el.textContent!.replaceAll('\u00a0',' ');
      const node=el.firstChild!;
      const tops=['200 : 100 = 2','2 × 15 = 30'].map(s=>{
        const start=content.indexOf(s);
        if(start<0)return [];
        const range=document.createRange();
        range.setStart(node,start);range.setEnd(node,start+s.length);
        return [...new Set([...range.getClientRects()].map(r=>Math.round(r.top)))];
      });
      return {content,tops};
    });
    expect(proof.tops.map(x=>x.length)).toEqual([1,1]);
    expect(proof.tops[1][0]).toBeGreaterThan(proof.tops[0][0]);
    expect(proof.content).toMatch(/\n1\. Находим 1%:/);
    expect(proof.content).toMatch(/\n2\. Умножаем на 15:/);
    await expectNoHorizontalScroll(page);
  });
}
