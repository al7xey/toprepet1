import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

for(const width of [390,1440]) test('Обязательные поля заявки идут до необязательных, на широком экране используют одну строку '+width,async({page,baseURL})=>{
  test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Только локальный демостенд');
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await page.setViewportSize({width,height:width===390?844:900});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Помощь с учёбой'}).getByRole('link',{name:/Создать заявку/}).click();
  const wizard=page.locator('.p-request-wizard');
  const description=wizard.getByLabel('Описание задачи');
  const level=wizard.getByRole('button',{name:'5–9 класс',exact:true});
  await wizard.getByRole('button',{name:'Математика',exact:true}).click();
  await level.click();
  const card=(target:import('@playwright/test').Locator)=>target.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," trk-card ")][1]');
  const choices=card(level), task=card(description), goal=card(wizard.getByRole('heading',{name:'Цель',exact:true}));
  const time=card(wizard.getByRole('heading',{name:'Удобное время · необязательно',exact:true}));
  const budget=card(wizard.getByRole('heading',{name:'Бюджет за урок',exact:true}));
  const taskBox=await task.boundingBox(), levelBox=await choices.boundingBox();
  if(process.env.REQUEST_PRIORITY_CAPTURE) await page.screenshot({path:process.env.REQUEST_PRIORITY_CAPTURE+'-'+width+'.png'});
  expect(taskBox!.y).toBeLessThan((await goal.boundingBox())!.y);
  expect(taskBox!.y).toBeLessThan((await time.boundingBox())!.y);
  expect(taskBox!.y).toBeLessThan((await budget.boundingBox())!.y);
  if(width===1440){
    expect(Math.abs(taskBox!.y-levelBox!.y)).toBeLessThan(3);
    expect(taskBox!.x).toBeGreaterThan(levelBox!.x+levelBox!.width-1);
  } else expect(taskBox!.y).toBeGreaterThanOrEqual(levelBox!.y+levelBox!.height);
  await expect(task.getByText('Что нужно',{exact:true})).toHaveCount(0);
  await description.fill('Нужны занятия по математике, разобрать дроби.');
  await expectNoHorizontalScroll(page);
  await wizard.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.goBack();
  await expect(description).toHaveValue('Нужны занятия по математике, разобрать дроби.');
  await expect(level).toHaveAttribute('aria-pressed','true');
});
