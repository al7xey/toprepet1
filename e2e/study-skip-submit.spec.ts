import {expect, test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import {chooseAnswer,expectQuizStep,expectUngradedQuiz,percentages,quizBack,quizNext,quizSkip,quizSubmit,quizScore,scoreText} from './study-answers';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440]){
  test(`Заполненный после пропуска тест можно сразу сдать на ${width}px`, async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный Django с синтетическим учеником');
    const student=width===1440;
    await page.setViewportSize({width,height:width===390?844:900});
    if(student)await login(page,'student');
    const {quiz}=percentages;
    let writes=0;
    page.on('request',req=>{if(req.method()==='POST'&&req.url()===api+'/me/study-results/math/percent')writes++;});
    await page.goto('/learn/math/percent?practice=library');
    await expectQuizStep(page,quiz,0);await quizSkip(page).click();
    for(let i=1;i<quiz.length;i++){
      await expectQuizStep(page,quiz,i);await chooseAnswer(page,quiz[i],quiz[i].correct);
      if(i<quiz.length-1)await quizNext(page).click();
    }
    await expect(quizSubmit(page)).toBeDisabled();await expectUngradedQuiz(page);expect(writes).toBe(0);
    await page.getByRole('button',{name:'К пропущенному вопросу',exact:true}).click();
    await expectQuizStep(page,quiz,0);await chooseAnswer(page,quiz[0],quiz[0].correct);
    await expect(page.getByText('Ответы: '+quiz.length+' из '+quiz.length,{exact:true})).toBeVisible();
    await expectUngradedQuiz(page);expect(writes).toBe(0);
    await page.locator('.p-study-question').scrollIntoViewIfNeeded();
    if(process.env.STUDY_FINISH_CAPTURE)await page.screenshot({path:process.env.STUDY_FINISH_CAPTURE+'-'+width+'.png'});
    await expect(quizSubmit(page)).toBeEnabled();await expect(quizSubmit(page)).toHaveClass(/btn-primary/);
    await expect(quizNext(page)).toHaveClass(/btn-line/);
    await expect(page.locator('.p-study-question .btn-primary')).toHaveCount(1);
    await expectNoHorizontalScroll(page);
    // Revisiting an answer remains possible without postponing submission again.
    await quizNext(page).click();await expectQuizStep(page,quiz,1);
    await quizBack(page).click();await expectQuizStep(page,quiz,0);
    await expect(quizSubmit(page)).toBeEnabled();expect(writes).toBe(0);
    const saved=student?page.waitForResponse(hit=>hit.request().method()==='POST'&&hit.url()===api+'/me/study-results/math/percent'):null;
    await quizSubmit(page).click();
    await expect(quizScore(page)).toHaveText(scoreText(quiz.length,quiz));
    if(saved){
      const response=await saved;expect(response.ok()).toBe(true);
      // A matching published bank can canonically store the library answers as
      // non-bundled; the submitted choices and actual grade must stay exact.
      expect(response.request().postDataJSON()).toMatchObject({bundled:true,answers:quiz.map(q=>q.correct)});
      expect(await response.json()).toMatchObject({score:quiz.length,total:quiz.length});
      await expect(page.getByRole('link',{name:'Результаты в профиле'})).toBeVisible();
      expect(writes).toBe(1);
    }else expect(writes).toBe(0);
    await page.reload();
    await expect(quizScore(page)).toHaveText(scoreText(quiz.length,quiz));
    if(student)await expect(page.getByRole('link',{name:'Результаты в профиле'})).toBeVisible();
    expect(writes).toBe(student?1:0);
    await expectNoHorizontalScroll(page);
  });
}
