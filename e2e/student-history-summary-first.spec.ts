import { test, expect } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit') test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Только демо: три завершенных урока и ни одного конспекта');

test('сводка показывает состоявшиеся уроки до пустого списка конспектов', async({page,browserName},info)=>{
  await login(page,'student');
  await page.goto('/me/history');
  const summary=page.getByRole('region',{name:'Сводка',exact:true});
  const empty=page.getByText('Пока нет конспектов от репетиторов',{exact:true});
  await expect(summary).toBeVisible();
  await expect(summary.getByText('3',{exact:true})).toBeVisible();
  const subject=summary.getByRole('listitem').filter({hasText:'Английский язык'});
  await expect(subject).toBeVisible();
  await expect(subject).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(subject).toHaveCSS('border-radius','0px');
  await expect(empty).toBeVisible();
  expect((await summary.boundingBox())!.y).toBeLessThan((await empty.boundingBox())!.y);
  await expectNoHorizontalScroll(page);
  if(process.env.HISTORY_SUMMARY_PROOF) await page.screenshot({path:process.env.HISTORY_SUMMARY_PROOF+'-'+info.project.name+'-'+browserName+'.png',fullPage:true});
  await page.getByRole('link',{name:'К урокам',exact:true}).click();
  await expect(page).toHaveURL(/\/me\/lessons$/);
});
