import { expect, test } from '@playwright/test';
import { percentages, fillQuiz, correctChoices, wrongChoice, quizReview, quizRepeat, quizSubmit } from './study-answers';

test('Тарифы: условия до тарифных карточек и прямой переход к сравнению для репетитора', async ({page}) => {
  await page.goto('/pricing/');
  const note = page.locator('.account-pricing-note'), initial = page.getByRole('article').first();
  const positions = await Promise.all([note,initial].map(el=>el.boundingBox()));
  expect(positions[0]!.y+positions[0]!.height).toBeLessThan(positions[1]!.y);
  const target=page.getByRole('heading',{name:'Репетитору',exact:true});
  await page.getByRole('navigation',{name:'Тарифы по роли'}).getByRole('link',{name:'Репетитору'}).click();
  await expect(page).toHaveURL(/#pricing-tutor$/);
  await expect(target).toBeInViewport();
  await expect(target).toBeFocused();
});

test('Несуществующий предмет не подменяется всеми тестами, сброс сохраняет поиск', async({page})=>{
  await page.goto('/learn/?'+new URLSearchParams({subject:'Несуществующий предмет',q:'процент'}));
  await expect(page.getByText('Темы не найдены',{exact:true})).toBeVisible();
  await expect(page.locator('.p-study-index a')).toHaveCount(0);
  await page.getByRole('button',{name:'Все предметы',exact:true}).click();
  await expect(page.getByRole('link',{name:'Проценты от числа',exact:true})).toBeVisible();
  const counter=page.locator('.p-study-result-count');
  await expect(counter).toContainText('Найдено тем:');
  expect((await counter.boundingBox())!.width).toBeGreaterThan(30);
  await expect(page.getByRole('searchbox',{name:'Поиск по темам'})).toHaveValue('процент');
});

test('Разбор теста показывает каждый выбранный ответ и оставляет только ошибки без потери номеров',async({page})=>{
  await page.goto('/learn/math/percent');
  const {quiz}=percentages, choices=correctChoices(quiz);choices[1]=wrongChoice(quiz[1]);
  await fillQuiz(page,quiz,choices);await quizSubmit(page).click();await quizReview(page).click();
  const list=page.locator('.p-study-review-list'), mistakes=page.getByRole('checkbox',{name:/Только ошибки/});
  await expect(list.getByText(/^Ваш ответ:/)).toHaveCount(quiz.length);
  await mistakes.check();await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list.getByText('Вопрос 2 из '+quiz.length)).toBeVisible();
  await expect(list.getByText('Ваш ответ: '+quiz[1].options[choices[1]],{exact:true})).toBeVisible();
  await mistakes.uncheck();await expect(list.getByRole('listitem')).toHaveCount(quiz.length);
  await quizRepeat(page).click();await expect(mistakes).toHaveCount(0);
});
