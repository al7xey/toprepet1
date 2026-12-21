import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import { chooseAnswer, expectQuizStep, percentages, quizBack, quizSkip } from './study-answers';

test('полоса теста показывает ответы, а не позицию вопроса', async ({page,baseURL},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  const origin=new URL(baseURL!).origin;
  await page.route(url=>/^https?:$/.test(url.protocol) && url.origin!==origin,route=>route.abort());
  await page.goto('/learn/math/percent/');
  await expectQuizStep(page,percentages.quiz,0);
  const bar=page.locator('.p-study-progress progress');
  const label=page.locator('.p-study-progress-count');
  const values:number[]=[];
  const measure=async (name:string)=>{
    const value=await bar.evaluate((el:HTMLProgressElement)=>el.value);
    values.push(value);
    if(process.env.TOPREPET_STUDY_PROGRESS_PROOF){
      await bar.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.screenshot({path:`${process.env.TOPREPET_STUDY_PROGRESS_PROOF}-${info.project.name}-${name}.png`,animations:'disabled'});
    }
  };
  await expect(label).toHaveText('Ответы: 0 из 10');
  await measure('initial');
  await quizSkip(page).press('Enter');
  await expectQuizStep(page,percentages.quiz,1);
  await expect(label).toHaveText('Ответы: 0 из 10');
  await measure('skipped');
  await chooseAnswer(page,percentages.quiz[1],percentages.quiz[1].correct);
  await expect(label).toHaveText('Ответы: 1 из 10');
  await measure('answered');
  await quizBack(page).press('Enter');
  await expectQuizStep(page,percentages.quiz,0);
  await expect(label).toHaveText('Ответы: 1 из 10');
  await measure('back');
  await expectNoHorizontalScroll(page);
  expect(values).toEqual([0,0,1,1]);
  await expect(page.getByRole('progressbar',{name:'Ответы в тесте'})).toBeVisible();
});
