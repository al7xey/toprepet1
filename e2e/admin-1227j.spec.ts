import {expect,test,type Page} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const before=process.env.J_BEFORE==='1',capture=process.env.J_CAPTURE;
test.beforeEach(async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное демо');
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
});
async function shot(page:Page,key:string,target?:ReturnType<Page['locator']>){
 if(target)await target.scrollIntoViewIfNeeded();
 await page.evaluate(()=>document.fonts.ready);await expectNoHorizontalScroll(page);
 if(capture)await page.screenshot({path:capture+'/'+(process.env.E2E_NEW_BROWSER==='webkit'?'webkit':'chromium')+'-'+page.viewportSize()?.width+'-'+key+'.png',animations:'disabled'});
}
async function seed(page:Page){await login(page,'admin');await page.evaluate(()=>{
 const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
 s.lessons=[{id:'j-c1',tutorId:s.tutors[0].id,tutorName:'Вера Иванова',studentName:'Иван Петров',subject:'Математика',start:'2026-12-01T10:00:00Z',status:'cancelled',cancelledAt:'2026-12-01T09:00:00Z',price:1200},{id:'j-c2',tutorId:s.tutors[1].id,tutorName:'Мария Сидорова',studentName:'Антон Орлов',subject:'Математика',start:'2026-12-01T10:00:00Z',status:'cancelled',cancelledAt:null,price:1500}];
 s.documents={[s.tutors[0].id]:Array.from({length:101},(_,i)=>({id:'j-doc-'+String(i).padStart(3,'0'),title:'Документ '+String(i).padStart(3,'0'),status:'checking',revision:1,downloadUrl:null}))};
 localStorage.setItem(key,JSON.stringify(s));
});}
test('J-AD-01 отмены: порядок слов поиска не влияет на найденного участника',async({page})=>{
 await seed(page);await page.goto('/admin/cancellations');
 const search=page.getByRole('searchbox',{name:'Поиск по участникам'});await search.fill('Петров Иван');
 await expect(page.getByText(before?'Отмены не найдены':'Найдено: 1 из 2',{exact:true})).toBeVisible();
 await shot(page,'J-AD-01');
 if(!before)await expect(page.getByRole('article')).toContainText('Иван Петров');
});
test('J-AD-02 время отмены неизвестно: статус виден в карточке и не выдумывает классификацию',async({page})=>{
 await seed(page);await page.goto('/admin/cancellations');
 const select=page.getByLabel('Время отмены',{exact:true});await select.selectOption('unknown');
 const row=page.getByRole('article');await expect(row).toContainText('Антон Орлов');await expect(row).toContainText('Время отмены неизвестно');
 if(before)await expect(row.getByText('Время не указано',{exact:true})).toHaveCount(0);else await expect(row.getByText('Время не указано',{exact:true})).toBeVisible();
 await shot(page,'J-AD-02',row);
});
test('J-AD-03 поиск по странице документов не скрывает следующую страницу',async({page})=>{
 await seed(page);await page.goto('/admin/documents');
 const search=page.getByRole('searchbox',{name:'Поиск на странице документов'});
 await search.fill('Документ 000');await expect(page.getByText('Документ 000',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Следующие документы'}).click();
 const expected=before?'Документы не найдены на этой странице':'Документ 100';
 await expect(page.getByText(expected,{exact:true})).toBeVisible();
 await shot(page,'J-AD-03',page.getByText(expected,{exact:true}));
 if(!before)await expect(search).toHaveValue('');
});
test('J-AD-04 помощь администратора не ведет его в кабинет ученика',async({page})=>{
 await login(page,'admin');await page.goto('/help/');
 await page.getByRole('button',{name:'Связаться с поддержкой',exact:true}).click();
 await expect(page.getByRole('link',{name:before?'Открыть мои уроки':'Открыть споры',exact:true})).toBeVisible();
 await shot(page,'J-AD-04',page.locator('#help-contact'));
 if(!before){await expect(page.getByRole('link',{name:'Открыть мои уроки'})).toHaveCount(0);await expect(page.getByRole('link',{name:'Открыть споры'})).toHaveAttribute('href','/admin/disputes')}
});
test('J-AD-05 документы сохраняют введенный запрос при браузерном возврате',async({page})=>{
 await page.goto('/legal/');const search=page.getByRole('searchbox',{name:'Поиск по документам и разделам'});
 await search.fill('возврат');await page.getByRole('link',{name:'Возврат денег',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Возврат денег',exact:true})).toBeFocused();
 await page.goBack();await expect(search).toBeVisible();const value=await search.inputValue();console.log('legal back value',value);
 if(!before)await expect(search).toHaveValue('возврат');
 await shot(page,'J-AD-05',search);
});

test('J-AD-06 обновление списка анкет показывает занятое состояние и блокирует повтор',async({page})=>{
 await login(page,'admin');await page.goto('/admin/profiles');
 const refresh=page.getByRole('button',{name:'Обновить список',exact:true});await expect(refresh).toBeEnabled();
 // Pause the synthetic request timer while the visible refresh action is active.
 await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+2000));
 await refresh.evaluate(e=>(e as HTMLButtonElement).click());
 await page.waitForTimeout(50);
 if(before)await expect(refresh).toBeEnabled();else await expect(refresh).toBeDisabled();
 await shot(page,'J-AD-06',refresh);
 await page.clock.resume();
 await expect(refresh).toBeEnabled();
});
