import {expect, test} from '@playwright/test';
import {fillQuiz,percentages} from './study-answers';
import {expectNoHorizontalScroll} from './helpers';
for(const width of [320,390]){
  test(`Оба счетчика заполненного теста в одну строку на ${width}px`, async({page})=>{
    await page.setViewportSize({width,height:width===320?568:844});
    await page.goto('/learn/math/percent?practice=library');await fillQuiz(page,percentages.quiz);
    const progress=page.locator('.p-study-progress');
    await expect(progress.getByText('Вопрос 10 из 10',{exact:true})).toBeVisible();
    await expect(progress.getByText('Ответы: 10 из 10',{exact:true})).toBeVisible();
    await progress.scrollIntoViewIfNeeded();
    if(process.env.STUDY_COUNT_CAPTURE)await page.screenshot({path:process.env.STUDY_COUNT_CAPTURE+'-'+width+'.png'});
    const geometry=await progress.evaluate(el=>{
      const box=el.getBoundingClientRect();return [...el.querySelectorAll('span')].map(span=>{
        const range=document.createRange();range.selectNodeContents(span);const r=range.getBoundingClientRect();
        // React splits the dynamic counters into text nodes; several fragments
        // at the same vertical coordinate are still one visual line.
        const lines:number[]=[];
        for(const rect of Array.from(range.getClientRects()))if(!lines.some(top=>Math.abs(top-rect.top)<=1))lines.push(rect.top);
        return {lines:lines.length,left:r.left,right:r.right,top:r.top,bottom:r.bottom,inside:r.left>=box.left-1&&r.right<=box.right+1};
      });
    });
    expect(geometry.every(g=>g.lines===1&&g.inside),JSON.stringify(geometry)).toBe(true);
    expect(geometry[0].right).toBeLessThan(geometry[1].left);
    expect(Math.min(geometry[0].bottom,geometry[1].bottom)-Math.max(geometry[0].top,geometry[1].top)).toBeGreaterThan(0);
    await expectNoHorizontalScroll(page);
  });
}
