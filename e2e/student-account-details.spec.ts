import {expect, test} from '@playwright/test';
import type {Page,TestInfo} from '@playwright/test';
import type {Lesson} from '../frontend/src/new-design/api/types';
import {login,expectNoHorizontalScroll} from './helpers';

test.use({ timezoneId:'America/Toronto' });
if(process.env.E2E_NEW_BROWSER==='webkit') test.use({browserName:'webkit'});
const screenshot = async(page:Page,info:TestInfo,name:string) => {
  if(process.env.STUDENT_DETAIL_PROOF){
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:process.env.STUDENT_DETAIL_PROOF+'/'+name+'-'+info.project.name+'.png',animations:'disabled'});
  }
};
test.beforeEach(async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await login(page,'student');
});

test('Настройки: можно выбрать часовой пояс устройства, цифровой новый пароль сразу объясняется в поле',async({page},info)=>{
  await page.goto('/me/account/settings');
  await page.getByRole('button',{name:'Личные данные'}).click();
  const zone=page.getByRole('combobox',{name:'Часовой пояс'});
  await zone.selectOption('America/Toronto');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByRole('button',{name:'Личные данные'}).click();
  await expect(zone).toHaveValue('America/Toronto');
  await page.goto('/me/account/settings');
  await page.getByRole('button',{name:'Сменить пароль'}).click();
  const newPassword=page.getByLabel('Новый пароль',{exact:true});
  await newPassword.fill('１２３４５６７８９');
  await page.getByLabel('Текущий пароль',{exact:true}).fill('demo');
  await page.getByRole('button',{name:'Сменить пароль',exact:true}).click();
  await expect(newPassword).toBeFocused();
  await expect(newPassword).toHaveAccessibleDescription('Пароль не может состоять только из цифр.');
  await screenshot(page,info,'password');
});

test('Из списка репетиторов: прошлогодний урок с годом и прямое открытие существующего диалога',async({page},info)=>{
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    for(const lesson of s.lessons as Lesson[])if(lesson.tutorId==='ekaterina-morozova' && lesson.status==='completed')lesson.start='2008-05-04T10:00:00Z';
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/me/tutors');
  const card=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Екатерина Морозова'})});
  await expect(card).toContainText('2008');
  const link=card.getByRole('link',{name:'Написать'});
  await expect(link).toHaveAttribute('href','/me/chats/c-1');
  await card.scrollIntoViewIfNeeded();
  await screenshot(page,info,'roster');
  await link.click();await expect(page).toHaveURL(/\/me\/chats\/c-1\/?$/);
});

test('Бесплатный обычный урок и согласованный формат не противоречат памятке о записи',async({page},info)=>{
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    const lesson=(s.lessons as Lesson[]).find(l=>l.id==='l-1')!;
    Object.assign(lesson,{price:0,status:'confirmed',agreedFormat:'in_person',kind:'regular'});
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/book/ekaterina-morozova/done?lesson=l-1');
  await expect(page.getByRole('heading',{name:'Запись подтверждена'})).toBeVisible();
  await expect(page.locator('.p-book-outcome-facts')).toContainText('Бесплатно');
  await expect(page.locator('.p-book-outcome-note')).toHaveText('Адрес очного урока согласуйте в чате.');
  await screenshot(page,info,'receipt');
  await expectNoHorizontalScroll(page);
});

test('Обращение: короткая причина, фокус на пропуске, один символ на эмодзи',async({page},info)=>{
  await page.goto('/me/lessons/l-7');
  await page.getByRole('link',{name:'Сообщить о проблеме'}).click();
  await page.getByRole('button',{name:'Отправить обращение'}).click();
  await expect(page.getByRole('button',{name:'Репетитор не пришёл'})).toBeFocused();
  const reason=page.getByRole('button',{name:'Урок не по плану'});
  const lines=await reason.evaluate(e=>{ const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length;});
  expect(lines).toBe(1);
  await reason.click();
  const field=page.getByRole('textbox',{name:'Подробности'});
  await field.fill('🙂'.repeat(10));
  await page.getByRole('button',{name:'Отправить обращение'}).click();
  await expect(field).toBeFocused();await expect(field).toHaveAccessibleDescription('Напишите хотя бы 20 символов');
  await screenshot(page,info,'report');
  await field.fill('Мы договорились о разборе задания, но разбирали другую тему.');
  await page.getByRole('button',{name:'Отправить обращение'}).click();
  await expect(page).toHaveURL(/\/me\/disputes\//);
  await expect(page.getByText('Урок прошёл не так, как договаривались',{exact:true})).toBeVisible();
});

test('Отзыв: отправленная версия не допускает правок во время доставки',async({page})=>{
  await page.goto('/me/lessons/l-4/review');
  await page.getByRole('radio',{name:/5 из 5/}).check();
  const text=page.getByLabel('Ваш отзыв');
  await text.fill('Мы разобрали непростую задачу с параметром на уроке.');
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+5000));
  await page.getByRole('button',{name:'Отправить отзыв'}).evaluate((b:HTMLButtonElement)=>b.click());
  await expect(text).toBeDisabled();
  await expect(page.getByRole('radio').first()).toBeDisabled();
  await page.clock.runFor(2000);
  await expect(page).toHaveURL(/\/me\/lessons\/l-4\/?$/);
});
