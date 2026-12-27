import { expect, test } from '@playwright/test';
import { chooseStudySubject, percentages, quizNext, quizRepeat, quizScore, quizGroup, quizSubmit, chooseAnswer } from './study-answers';
import { expectNoHorizontalScroll } from './helpers';

test('гость находит тест, возвращается к поиску и может сбросить пустую выдачу', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation',{name:'Помощь с учёбой'}).getByRole('link',{name:/^Тестирование/}).click();
  const search = page.getByRole('searchbox', { name: 'Поиск по темам' });
  await search.fill('объем растрового');
  const topic = page.getByRole('link', { name: 'Объём растрового изображения', exact: true });
  await expect(topic).toBeVisible();
  await expect(page.locator('.p-study-index a')).toHaveCount(1);
  await topic.press('Enter');
  const back = page.getByRole('link', { name: 'Все темы', exact: true });
  const title = page.getByRole('heading', { name: 'Объём растрового изображения', level: 1 });
  const [arrow, heading, rail] = await Promise.all([back.boundingBox(), title.boundingBox(), page.locator('.p-study-topic .trk-pagehead').boundingBox()]);
  expect(arrow!.x + arrow!.width).toBeLessThan(heading!.x);
  expect(Math.abs(heading!.x + heading!.width / 2 - rail!.x - rail!.width / 2)).toBeLessThan(2);
  await expectNoHorizontalScroll(page);
  await back.click();
  await expect(search).toHaveValue('объем растрового');
  await expect(topic).toBeFocused();
  await search.fill('несуществующее слово');
  await expect(page.getByText('Темы не найдены', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить поиск' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('link', { name: 'Линейные уравнения', exact: true })).toBeVisible();
});

test('сброс текста поиска сохраняет предмет и путь назад из темы', async ({ page }) => {
  await page.goto('/learn/?' + new URLSearchParams({subject:'Физика', q:'несуществующее слово'}));
  await page.getByRole('button', { name:'Сбросить поиск' }).click();
  const subject = page.getByRole('toolbar', { name: 'Фильтры по предметам' }).getByRole('button', { pressed: true });
  await expect(subject).toHaveText('Физика');
  await expect(page).toHaveURL(url => !url.searchParams.has('q') && url.searchParams.get('subject') === 'Физика');
  const topics = page.getByRole('region', {name:'Физика', exact:true});
  await topics.getByRole('link').first().click();
  await page.getByRole('link', {name:'Все темы'}).click();
  await expect(subject).toHaveText('Физика');
});

test('выбор ответа не меняет высоту стеклянной строки и не сдвигает следующий вариант', async ({ page }) => {
  await page.goto('/learn/math/percent');
  const { quiz } = percentages;
  // Feedback precedes later cards and should move them down. Measure the first
  // group, before any feedback, to detect unintended changes to answer rows.
  const options = quizGroup(page, quiz[0]).locator('.trk-choice');
  await options.first().waitFor();
  await options.first().scrollIntoViewIfNeeded();
  const measure = () => options.evaluateAll(nodes => nodes.map(n => [n.getBoundingClientRect().height, n.getBoundingClientRect().top + window.scrollY]));
  const before = await measure();
  await options.first().click();
  await expect(options.first().getByRole('radio')).toBeChecked();
  expect(await measure()).toEqual(before);
  await options.nth(1).hover();
  expect(await measure()).toEqual(before);
  for (const question of quiz.slice(1)) {
    await quizNext(page).click();
    await chooseAnswer(page, question, question.correct);
  }
  await quizSubmit(page).click();
  await expect(quizScore(page)).toBeVisible();
  await expect(options).toHaveCount(0);
  await quizRepeat(page).click();
  await expect(options.first()).toBeVisible();
  expect(await measure()).toEqual(before);
});

test('Тема с главной сохраняется при возврате из теста, а сброшенная тема не появляется после обновления',async({page})=>{
  await page.goto('/');
  await page.getByRole('searchbox',{name:'Предмет или имя репетитора'}).fill('Линейные уравнения');
  await page.getByRole('navigation',{name:'Помощь с учёбой'}).getByRole('link',{name:/^Тестирование/}).click();
  const search=page.getByRole('searchbox',{name:'Поиск по темам'});
  await expect(search).toHaveValue('Линейные уравнения');
  const subject=page.getByRole('toolbar', { name: 'Фильтры по предметам' }).getByRole('button', { pressed: true });
  await chooseStudySubject(page, 'Математика');
  await page.reload();
  await expect(subject).toHaveText('Математика');
  await expect(search).toHaveValue('Линейные уравнения');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/study-filter-'+test.info().project.name+'.png'});
  await search.fill('');
  await page.reload();
  await expect(search).toHaveValue('');
  await search.fill('Линейные уравнения');
  await page.getByRole('link',{name:'Линейные уравнения',exact:true}).click();
  await page.getByRole('link',{name:'Все темы',exact:true}).click();
  await expect(search).toHaveValue('Линейные уравнения');
  await search.fill('');
  await page.reload();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('link',{name:'Проценты от числа',exact:true})).toBeVisible();
});

test('возврат из теста сохраняет все выбранные предметы', async ({page}) => {
  await page.goto('/learn');
  const bar = page.getByRole('toolbar', {name:'Фильтры по предметам'});
  for (const name of ['Математика', 'Физика']) {
    await bar.getByRole('button', {name, exact:true}).click();
  }
  const pressed = bar.getByRole('button', {pressed:true});
  await expect(pressed).toHaveText(['Математика', 'Физика']);
  await page.getByRole('region', {name:'Физика', exact:true}).getByRole('link').first().click();
  await page.getByRole('link', {name:'Все темы'}).click();
  await expect(pressed).toHaveText(['Математика', 'Физика']);
});
