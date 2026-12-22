import { expect,test, type Page } from '@playwright/test';
import { login } from './helpers';

test.setTimeout(180000);
async function capture(page:Page,key:string, size:string){
  if(process.env.UX_EVIDENCE) {
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:process.env.UX_EVIDENCE+'/'+key+'-'+(process.env.UX_PHASE||'after')+'-'+size+'.png'});
  }
}

test('simple public routes preserve the next step',async({page},info)=>{
  await page.goto('/legal'); await page.getByRole('heading',{name:'Документы',exact:true}).waitFor();
  await capture(page,'docs',info.project.name);
  await expect(page.getByText('Правила работы сервиса, условия для репетиторов и информация об оплате.')).toHaveCount(0);
  await page.goto('/ready'); await page.getByRole('link',{name:'К каталогу'}).waitFor();
  await capture(page,'ready',info.project.name);
  await expect(page.getByText('Сейчас нет свободных репетиторов',{exact:true})).toBeVisible();
  await page.goto('/assistant'); await page.getByRole('button',{name:'История',exact:true}).waitFor();
  await capture(page,'assistant',info.project.name);
  await expect(page.getByRole('button',{name:'Новый чат'})).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'Сообщение помощнику'})).toBeVisible();
});

test('student sees results and lesson details without repeating their identity and date',async({page},info)=>{
  await login(page,'student');
  await page.goto('/me/requests'); const request=page.locator('article.trk-request').first(); await request.waitFor();
  await capture(page,'own-requests',info.project.name);
  await expect(request).toContainText(/отклик/);
  await expect(request.locator('.trk-person')).toHaveCount(0);
  await request.getByRole('link',{name:'Отклики'}).click(); await expect(page).toHaveURL(/\/me\/requests\/[^/]+/);
  await page.goto('/me/lessons/l-1');
  const start=page.locator('time[data-lesson-start]'); await start.waitFor();
  await capture(page,'lesson',info.project.name);
  await expect(start).toHaveText(/МСК/);
  await expect(page.locator('.rowline').filter({hasText:'Когда (МСК)'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Открыть переписку'})).toBeVisible();
});

test('tutor sees the deadline and can publish without inventing a subject',async({page},info)=>{
  await login(page,'tutor');
  await page.goto('/tutor/lessons'); const deadline=page.locator('.trk-person-text time').first(); await deadline.waitFor(); await deadline.scrollIntoViewIfNeeded();
  await capture(page,'deadline',info.project.name);
  await expect(deadline.locator('..')).toHaveText(/Ответьте до .+МСК/);
  await page.goto('/tutor/materials'); const title=page.getByLabel('Название',{exact:true}); await title.waitFor();
  await capture(page,'materials',info.project.name);
  await expect(title).toHaveAttribute('required',''); await expect(page.getByLabel('Текст материала')).toHaveAttribute('required','');
  await title.fill('Проверка пустого предмета'); await page.getByLabel('Текст материала').fill('Небольшой учебный материал для проверки формы.');
  await expect(page.getByLabel('Предмет (необязательно)')).toHaveValue('');
  await page.getByRole('button',{name:'Добавить в анкету'}).click();
  await expect(page.getByRole('heading',{name:'Проверка пустого предмета'})).toBeVisible();
});

test('guest history has balanced back and new-chat controls; pricing explains the hour', async({page},info)=>{
  await page.goto('/assistant'); const hist=page.getByRole('button',{name:'История',exact:true}); await hist.waitFor(); await hist.click();
  const panel=page.getByRole('complementary',{name:'История гостевых чатов'});
  const header=panel.locator('header'); const title=header.locator('h2');
  const back=header.getByRole('button',{name:'К чату'}), plus=header.getByRole('button',{name:'Новый чат'});
  const [tb,bb,pb,hb]=await Promise.all([title,back,plus,header].map(loc=>loc.boundingBox()));
  expect(tb!.x).toBeGreaterThan(bb!.x);expect(pb!.x).toBeGreaterThan(tb!.x);
  expect(Math.abs(tb!.x+tb!.width/2-hb!.x-hb!.width/2)).toBeLessThan(2);
  await capture(page,'guest-history',info.project.name);
  await plus.click();await expect(panel).toBeHidden();await expect(page.getByRole('textbox',{name:'Сообщение помощнику'})).toBeVisible();
  await hist.click(); await back.click(); await expect(hist).toBeFocused();
  await page.goto('/help'); const faq=page.locator('details').filter({hasText:'Сколько стоят занятия?'});await faq.locator('summary').click();await faq.scrollIntoViewIfNeeded();
  await expect(faq).toContainText('Стоимость выбранного урока видна перед записью');
  await capture(page,'price-faq',info.project.name);
});
test('student history and roster emphasize useful information and messaging', async({page},info)=>{
  await login(page,'student');
  await page.goto('/me/history'); await page.getByRole('heading',{name:'Сводка'}).waitFor();
  await expect(page.getByText('Количество занятий не показывает',{exact:false})).toHaveCount(0);
  await capture(page,'history-summary',info.project.name);
  await page.goto('/me/tutors'); const card=page.locator('article').filter({hasText:'Екатерина Морозова'}).first();await card.waitFor();
  const actions=card.locator('.mr-actions a'); await expect(actions).toHaveText(['Написать','Анкета']);await capture(page,'roster',info.project.name);
  await actions.last().click(); await expect(page).toHaveURL(/teachers/); await page.goBack(); await expect(actions.last()).toBeFocused();
});
