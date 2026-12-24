import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit') test.use({browserName:'webkit'});
for(const viewport of [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1024,height:768},{width:1440,height:900}]){
  test(`Календарь использует фактическую ширину, сохраняя выбор и стоимость · ${viewport.width}`,async({page,baseURL},info)=>{
    test.skip(info.project.name!=='desktop'||!!process.env.E2E_API_URL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированный синтетический стенд.');
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date('2029-01-15T07:00:00Z'));
    await login(page,'student');
    await page.evaluate(()=>{
      const key='toprepet-mock-v5', state=JSON.parse(localStorage.getItem(key)!);
      state.weeks['ekaterina-morozova']={days:Array.from({length:7},(_,i)=>({weekday:i+1,intervals:[{from:'16:00',to:'21:00'}]}))};
      state.exceptions['ekaterina-morozova']=[];
      state.lessons=state.lessons.filter((lesson:{tutorId:string})=>lesson.tutorId!=='ekaterina-morozova');
      localStorage.setItem(key,JSON.stringify(state));
    });
    await page.goto('/book/ekaterina-morozova');
    const calendar=page.getByRole('region',{name:'Когда',exact:true});
    const hours=calendar.getByRole('tabpanel').getByRole('button');
    await expect(hours).toHaveCount(4);
    await expect(calendar.getByText('Время по МСК',{exact:true})).toHaveCount(1);
    await expect(calendar.locator('.trk-date-toolbar').getByText('Время по МСК')).toBeVisible();
    const grid=await calendar.getByRole('tabpanel').evaluate(node=>{
      const r=node.getBoundingClientRect();
      return {width:r.width,pickerWidth:node.parentElement!.getBoundingClientRect().width,hours:Array.from(node.querySelectorAll('button')).map(b=>{const box=b.getBoundingClientRect();return {top:box.top,width:box.width,height:box.height}})};
    });
    expect(grid.hours.every(h=>h.width>=43.9&&h.height>=43.9)).toBeTruthy();
    if(viewport.width===1440){
      expect(Math.abs(grid.width-grid.pickerWidth)).toBeLessThanOrEqual(1);
      expect(Math.max(...grid.hours.map(h=>h.top))-Math.min(...grid.hours.map(h=>h.top))).toBeLessThanOrEqual(1);
    }else if(viewport.width<=390){
      expect(grid.hours[3].top).toBeGreaterThan(grid.hours[0].top);
    }
    if(process.env.UX_BOOK_CALENDAR_AFTER && [390,1440].includes(viewport.width)) await page.screenshot({path:process.env.UX_BOOK_CALENDAR_AFTER+'/booking-calendar-after-'+viewport.width+'.png',fullPage:true});
    const label=await hours.last().innerText();
    await hours.last().click();
    await expect(hours.last()).toHaveAttribute('aria-pressed','true');
    await expect(calendar.getByRole('button',{pressed:true})).toHaveText(label);
    const summary=page.locator('.p-book-review');
    await expect(summary).toContainText(label);
    await expect(summary).toContainText(/1\s200\s*₽/);
    await calendar.getByRole('tab').nth(1).click();
    await expect(calendar.getByRole('button',{pressed:true})).toHaveCount(0);
    await hours.first().click();
    await expect(summary).toContainText(await hours.first().innerText());
    await expect(summary).toContainText(/1\s200\s*₽/);
    await expectNoHorizontalScroll(page);
    if(viewport.width===1440){
      await page.evaluate(()=>{
        const key='toprepet-mock-v5', state=JSON.parse(localStorage.getItem(key)!);
        state.weeks['ekaterina-morozova'].days.forEach((day:{intervals:{from:string;to:string}[]})=>{
          day.intervals=[{from:'16:00',to:'17:00'}];
        });
        localStorage.setItem(key,JSON.stringify(state));
      });
      await page.goto('/book/ekaterina-morozova');
      await expect(hours).toHaveCount(1);
      const only=await hours.first().boundingBox();
      expect(only!.width).toBeGreaterThanOrEqual(43.9);
      expect(only!.width).toBeLessThan(180);
    }
  });
}
