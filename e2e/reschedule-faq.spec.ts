import {expect,test} from '@playwright/test';
test('the FAQ explains that a proposal leaves the current lesson time in place',async({page},info)=>{
  test.setTimeout(180000); await page.goto('/help');
  const before=process.env.UX_PHASE==='before';
  const prompt=page.getByText(before?'Как предложить другое время?':'Как отменить или перенести занятие?',{exact:true});
  await prompt.click();
  const answer=prompt.locator('..');
  if(before) await expect(answer).toContainText('Репетитор подтвердит перенос');
  else {
    await expect(answer).toContainText('Пока вторая сторона не согласилась, действует прежнее время');
    await expect(answer).toContainText('Отменить урок');
    await expect(page.getByText('Как предложить другое время?',{exact:true})).toHaveCount(0);
    const schema=await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(schema.join(' ')).toContain('Пока вторая сторона не согласилась');
  }
  if(process.env.UX_EVIDENCE) { await answer.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.UX_EVIDENCE+'/reschedule-faq-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'}); }
});
