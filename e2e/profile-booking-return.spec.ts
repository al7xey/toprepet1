import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
for(const viewport of [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1024,height:768},{width:1440,height:900}]){
 test(`Возврат из записи сохраняет выбранную длительность и время, ${viewport.width}px`,async({page,baseURL},info)=>{
  test.skip(info.project.name!=='desktop'||!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5';
    const state=JSON.parse(localStorage.getItem(key)!);
    const tutor=state.tutors.find(({id}:{id:string})=>id==='anna-sokolova');
    tutor.durations=[45,60,90];
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/teachers/anna-sokolova/?durationMin=45');
  const open=page.getByRole('button',{name:'Расписание',exact:true});
  await open.click();
  const schedule=page.getByRole('region',{name:'Расписание занятий'});
  const selected=schedule.getByRole('tabpanel').getByRole('button').first();
  await selected.click();
  const entry=page.getByRole('link',{name:'Записаться на урок',exact:true});
  const initial=new URL((await entry.getAttribute('href'))!,page.url());
  expect(initial.searchParams.get('durationMin')).toBe('45');
  expect(initial.searchParams.get('start')).toBeTruthy();
  await entry.click();
  const duration=page.getByRole('combobox',{name:'Длительность занятия',exact:true});
  await expect(duration).toHaveValue('45');
  await duration.selectOption('90');
  const candidate=page.getByRole('tabpanel').getByRole('button').first();
  await candidate.click();
  const chosen=await candidate.innerText();
  await page.getByRole('link',{name:'К анкете',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Анна Соколова',exact:true,level:1})).toBeVisible();
  if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/booking-return-'+viewport.width+'.png'});
  await expect(schedule).toBeVisible();
  await expect(schedule.getByRole('tabpanel').getByRole('button',{pressed:true})).toHaveText(chosen);
  const reopened=new URL((await entry.getAttribute('href'))!,page.url());
  expect(reopened.searchParams.get('durationMin')).toBe('90');
  expect(reopened.searchParams.get('start')).toBeTruthy();
  await expect(page.locator('.profile-fee')).toHaveText(/2\s250\s₽ за 1,5 часа/);
  await expectNoHorizontalScroll(page);
  if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/booking-return-'+viewport.width+'.png'});
 });
}

test('исчезнувшее свободное время после возврата не выбирается и не бронируется',async({page,baseURL})=>{
  test.skip(!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'student');
  await page.goto('/teachers/anna-sokolova/');
  await page.getByRole('button',{name:'Расписание',exact:true}).click();
  const first=page.getByRole('tabpanel').getByRole('button').first();
  await first.click();
  const link=page.getByRole('link',{name:'Записаться на урок',exact:true});
  const href=new URL((await link.getAttribute('href'))!,page.url());
  const slot=href.searchParams.get('start')!;
  expect(slot).toBeTruthy();
  await link.click();
  await expect(page.getByRole('tabpanel').getByRole('button',{pressed:true})).toBeVisible();
  const startDay=slot.slice(0,10);
  const lessonsBefore=await page.evaluate(startDay=>{
    const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
    state.exceptions['anna-sokolova']=[...(state.exceptions['anna-sokolova']??[]),{date:startDay,kind:'off',intervals:[]}];
    localStorage.setItem(key,JSON.stringify(state));
    return state.lessons.length;
  },startDay);
  await page.reload();
  await expect(page.getByText('Это время больше недоступно. Выберите другое.',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'К анкете',exact:true}).click();
  await expect(page.getByRole('region',{name:'Расписание занятий'})).toBeVisible();
  await expect(page.getByRole('tabpanel').getByRole('button',{pressed:true})).toHaveCount(0);
  expect(new URL((await link.getAttribute('href'))!,page.url()).searchParams.has('start')).toBe(false);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).lessons.length)).toBe(lessonsBefore);
});
