import {expect,test} from '@playwright/test';

test('Один вопрос с главной остаётся наброском во всех четырёх входах; Enter ведёт только в каталог',async({page,baseURL})=>{
 const api=process.env.E2E_API_URL;test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'')||!baseURL?.startsWith('http://127.0.0.1:'),'Только локально');
 const value='Проценты';
 const forbidden:string[]=[];
 page.on('request',r=>{if(r.method()==='POST'&&r.url().startsWith(api!)&&/\/(?:assistant\/(?:guest|threads)(?:\/|$)|requests(?:\?|$)|conversations(?:\?|$))/.test(r.url()))forbidden.push(r.url());});
 async function home(){await page.goto('/');const search=page.getByRole('searchbox',{name:'Предмет или имя репетитора'});await search.fill(value);return search;}
 await(await home()).press('Enter');await expect(page).toHaveURL(/\/teachers/);expect(new URL(page.url()).searchParams.get('query')).toBe(value);
 await home();await page.getByRole('link',{name:/Тестирование.*Проверьте/}).click();await expect(page.getByRole('searchbox',{name:'Поиск по темам'})).toHaveValue(value);
 await home();await page.getByRole('link',{name:/Спросить ИИ.*Разберите/}).click();await expect(page.getByRole('textbox',{name:'Сообщение помощнику'})).toHaveValue(value);
 await home();await page.getByRole('link',{name:/Создать заявку.*Укажите/}).click();await expect(page.getByLabel('Описание задачи')).toHaveValue(value);
 expect(forbidden).toEqual([]);
});
