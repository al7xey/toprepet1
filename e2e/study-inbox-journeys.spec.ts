import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';
import { percentages,chooseAnswer,quizNext,quizSubmit,scoreText } from './study-answers';

test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo; no providers or real messages.');
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test('пустой пересекающийся фильтр можно очистить целиком; перейти к вопросам и обратно к результату',async({page})=>{
  await page.goto('/learn/?'+new URLSearchParams({subject:'Физика',q:'ничегоненайдено'}));
  await page.getByRole('button',{name:'Сбросить фильтры'}).click();
  await expect(page.getByRole('searchbox',{name:'Поиск по темам'})).toHaveValue('');
  await expect(page.getByLabel('Предмет',{exact:true})).toHaveText('Все предметы');
  await page.getByRole('link',{name:percentages.title,exact:true}).click();
  await expect(page.getByText('Вопросов в тесте: '+percentages.quiz.length)).toBeVisible();
  await page.getByRole('button',{name:'К вопросам'}).click();
  await expect(page.locator('#study-quiz')).toBeFocused();
  for(let i=0;i<percentages.quiz.length;i++){
    const q=percentages.quiz[i];await chooseAnswer(page,q,q.correct);
    if(i<percentages.quiz.length-1)await quizNext(page).click();
  }
  await quizSubmit(page).click();await expect(page.locator('[data-score-fraction]')).toHaveText(scoreText(percentages.quiz.length,percentages.quiz));
  const review=page.locator('.p-study-review summary');await expect(review).toContainText('Без ошибок');await review.click();
  await page.getByRole('button',{name:'К результату'}).click();await expect(page.getByRole('heading',{name:'Результат теста'})).toBeFocused();
  await expectNoHorizontalScroll(page);
});
test('фильтр непрочитанных работает независимо от поиска и сохраняется в ссылке назад',async({page})=>{
  await login(page,'student');await page.goto('/me/chats');
  const filter=page.getByRole('button',{name:/Непрочитанные/});await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed','true');
  const rows=page.locator('nav.tg-rows a');await expect(rows).toHaveCount(1);await rows.first().click();
  await page.locator('.tg-compose textarea').waitFor();
  if(await page.locator('.tg-back').isVisible()){await page.locator('.tg-back').click();await expect(filter).toHaveAttribute('aria-pressed','true');}
  await expectNoHorizontalScroll(page);
});
test('публичный вход разделяет обзор, явный учебный диалог и конструктор репетитора',async({page})=>{
  await login(page,'student');await page.goto('/assistant');await expect(page).toHaveURL(/\/me\/assistant\/?$/);
  await expect(page.getByRole('region',{name:'Компактный чат'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Найти по математике'})).toBeVisible();
  await page.getByRole('link',{name:'Развернуть чат'}).click();await expect(page.getByRole('button',{name:'Найти репетитора',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Разобрать задачу',exact:true})).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});
test('вход репетитора ведет к подготовке материалов, а не в корень профиля',async({page})=>{
  await login(page,'tutor');await page.goto('/assistant');
  const exit=page.getByRole('link',{name:'К материалам Pro'});await exit.click();
  await expect(page).toHaveURL(/\/tutor\/pro-materials\/?$/);await expectNoHorizontalScroll(page);
});
