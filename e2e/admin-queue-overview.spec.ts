import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit') test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Синтетическая локальная демоверсия');

test('обзор анкеты доступен перед документами и решениями, обновление в шапке',async({page,browserName},info)=>{
  await login(page,'admin');
  await page.goto('/admin/profiles');
  const title=page.getByRole('heading',{name:'Анкеты репетиторов',exact:true});
  const refresh=page.getByRole('button',{name:'Обновить список',exact:true});
  await expect(refresh).toBeVisible();
  await expect(page.getByLabel('Поиск анкеты')).toBeVisible();
  await refresh.click();
  const row=page.getByRole('button',{name:'Открыть анкету: Екатерина Морозова'});
  await expect(row).toBeVisible();
  if((page.viewportSize()?.width??0)<=760){
    const [a,b]=await Promise.all([title.boundingBox(),refresh.boundingBox()]);
    expect(b!.y+b!.height/2).toBeGreaterThanOrEqual(a!.y);
    expect(b!.y+b!.height/2).toBeLessThanOrEqual(a!.y+a!.height);
  }
  if(process.env.ADMIN_QUEUE_PROOF) await page.screenshot({path:process.env.ADMIN_QUEUE_PROOF+'/admin-profiles-queue-after-'+info.project.name+'-'+browserName+'.png'});
  await row.click();
  const dialog=page.getByRole('dialog');
  const preview=dialog.locator('.ap-review-preview');
  const content=dialog.locator('details.ap-dialog-content');
  await expect(preview).toBeVisible();
  await expect(preview).not.toHaveText('');
  const summary=content.locator('summary');
  await expect(summary).toBeVisible();
  expect(await content.evaluate(el=>Boolean(el.compareDocumentPosition(el.closest('.trk-modal-body')!.querySelector('.trk-rows')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(dialog.getByRole('button',{name:'Скрыть',exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Оставить в каталоге'})).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Закрыть',exact:true})).toBeVisible();
  if(process.env.ADMIN_QUEUE_PROOF) await page.screenshot({path:process.env.ADMIN_QUEUE_PROOF+'/admin-profile-review-after-'+info.project.name+'-'+browserName+'.png'});
  await summary.click();
  await expect(content).toHaveAttribute('open','');
  await expect(preview).toBeHidden();
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeFocused();
});

test('номер жалобы и поиск не вытесняют очередь, фильтр и возврат работают',async({page,browserName},info)=>{
  await login(page,'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button',{name:'Пожаловаться на диалог'}).click();
  const reason='Проверка компактной очереди жалоб';
  await page.getByLabel('Причина жалобы').fill(reason);
  await page.getByRole('button',{name:'Отправить жалобу'}).click();
  const number=page.getByRole('dialog',{name:'Жалоба отправлена'}).locator('.p-report-receipt > b');
  await expect(number).not.toHaveText('');
  const id=await number.innerText();
  await logout(page);
  await login(page,'admin');
  await page.goto('/admin/chat-reports');
  const input=page.getByLabel('Номер обращения');
  const search=page.getByRole('button',{name:'Найти',exact:true});
  await expect(page.getByText(reason,{exact:true})).toBeVisible();
  const [a,b]=await Promise.all([input.boundingBox(),search.boundingBox()]);
  expect(b!.x).toBeGreaterThanOrEqual(a!.x+a!.width-1);
  expect(Math.abs(b!.y+b!.height-(a!.y+a!.height))).toBeLessThan(12);
  if(process.env.ADMIN_QUEUE_PROOF) await page.screenshot({path:process.env.ADMIN_QUEUE_PROOF+'/admin-report-toolbar-after-'+info.project.name+'-'+browserName+'.png'});
  await input.fill(id);
  await search.click();
  await expect(page.getByText(reason,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Сбросить поиск'}).click();
  const resolved=page.getByRole('tab',{name:'Рассмотренные'});
  await resolved.click();
  await expect(resolved).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Открытые'}).click();
  await expect(page.getByText(reason,{exact:true})).toBeVisible();
  await expectNoHorizontalScroll(page);
});
