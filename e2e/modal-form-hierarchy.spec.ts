import { expect,test } from '@playwright/test';
import { login } from './helpers';

test('в форме отклика отправка идёт первой, отмена остаётся вторичной', async ({page,baseURL}, info) => {
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(process.env.E2E_API_URL) || !local.test(baseURL ?? ''),'Только локальные демоданные');
  const origin=new URL(baseURL!).origin;
  await page.route(url=>/^https?:$/.test(url.protocol) && url.origin!==origin,route=>route.abort());
  await login(page,'tutor');
  await page.goto('/tutor/requests/r-3');
  const dialog=page.getByRole('dialog',{name:'Отклик на заявку'});
  const foot=dialog.locator('.trk-modal-foot');
  const primary=foot.getByRole('button',{name:'Отправить',exact:true});
  const secondary=foot.getByRole('button',{name:'Отмена',exact:true});
  await expect(primary).toBeVisible({timeout:15000});
  await expect(secondary).toBeVisible();
  if (process.env.TOPREPET_FORM_HIERARCHY_PROOF) await foot.screenshot({path:`${process.env.TOPREPET_FORM_HIERARCHY_PROOF}-${info.project.name}-response.png`,animations:'disabled'});
  await expect(foot.getByRole('button')).toHaveText(['Отправить','Отмена']);
  const a=(await primary.boundingBox())!,b=(await secondary.boundingBox())!;
  if (info.project.name==='phone') expect(a.y).toBeLessThan(b.y);
  else if (Math.abs(a.y-b.y)<8) expect(a.x).toBeLessThan(b.x);
  await secondary.click();
  await expect(dialog).toHaveCount(0);
});
