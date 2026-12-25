import { expect, test } from '@playwright/test';
import { login } from './helpers';

for (const width of [390, 1440]) for (const action of ['activate', 'clear'] as const) {
  test(`Готовность: ${action}, потерянный ответ проверяется без повторной записи на ${width}px`, async ({ page, browser, baseURL }) => {
    const host = /^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!host.test(baseURL ?? '') || !host.test(process.env.E2E_API_URL ?? ''), 'Только изолированный Django с одноразовой БД');
    const api = process.env.E2E_API_URL!;
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'tutor');
    await page.goto('/tutor/lessons');
    const panel = page.locator('.mr-ready-panel');
    const activate = panel.getByRole('button', { name: '30 минут', exact: true });
    const clear = panel.getByRole('button', { name: 'Выключить', exact: true });
    const verify = panel.getByRole('button', { name: 'Проверить статус', exact: true });
    await expect(activate.or(clear)).toBeEnabled();
    // Reset the previous local test's marker, then establish the actual initial state for this action.
    if (await clear.isVisible()) { await clear.click(); await expect(activate).toBeEnabled(); }
    if (action === 'clear') { await activate.click(); await expect(clear).toBeEnabled(); }
    let writes = 0, reads = 0, failRead = false;
    await page.route(api + '/tutor/ready', async route => {
      const method = route.request().method();
      if (method === 'POST' || method === 'DELETE') {
        expect(method).toBe(action === 'activate' ? 'POST' : 'DELETE');
        writes++;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        failRead = true;
        await route.abort(); // Commit occurred, but the browser never receives its response.
        return;
      }
      if (method === 'GET') {
        reads++;
        if (failRead) { await route.fulfill({ status: 503, json: { message: 'Временно недоступно' } }); return; }
      }
      await route.continue();
    });
    await (action === 'activate' ? activate : clear).click();
    await expect(panel.getByRole('alert')).toBeVisible();
    if (process.env.READY_CONFIRM_CAPTURE) await panel.screenshot({path: `${process.env.READY_CONFIRM_CAPTURE}-${action}-${width}.png`, animations: 'disabled'});
    await expect(verify).toBeVisible();
    await expect(activate).toHaveCount(0);
    await expect(clear).toHaveCount(0);
    await expect(panel.getByText('Активна', {exact:true})).toHaveCount(0);
    expect(writes).toBe(1);
    await verify.click();
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(verify).toBeEnabled();
    expect(writes).toBe(1);
    const publicContext = await browser.newContext({baseURL});
    try {
      const publicList = await publicContext.newPage();
      await publicList.goto('/ready');
      const row = publicList.getByRole('listitem').filter({ hasText: 'Екатерина Морозова' });
      if (action === 'activate') await expect(row.getByRole('link', {name:'Написать в чат'})).toBeVisible();
      else {
        await expect(publicList.getByText('Сейчас нет свободных репетиторов',{exact:true})).toBeVisible();
        await expect(row).toHaveCount(0);
      }
      failRead = false;
      await verify.click();
      await expect(action === 'activate' ? clear : activate).toBeEnabled();
      if (action === 'activate') {
        await expect(panel.getByText('Активна', {exact:true})).toBeVisible();
        // Both views show the exact same server deadline, not a local estimate or a renewed duration.
        expect(await panel.locator('time').getAttribute('datetime')).toBe(await row.locator('time').getAttribute('datetime'));
      } else await expect(panel.getByText('Активна', {exact:true})).toHaveCount(0);
      expect(writes).toBe(1); expect(reads).toBeGreaterThanOrEqual(3);
    } finally { await publicContext.close(); }
  });
}

test('Готовность: успешное чтение различает несохраненную и сохраненную запись', async ({page,baseURL}) => {
  const host=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!host.test(baseURL ?? '') || !host.test(process.env.E2E_API_URL ?? ''),'Только изолированный Django с одноразовой БД');
  await login(page,'tutor'); await page.goto('/tutor/lessons');
  const panel=page.locator('.mr-ready-panel');
  const activate=panel.getByRole('button',{name:'30 минут',exact:true});
  const clear=panel.getByRole('button',{name:'Выключить',exact:true});
  await expect(activate.or(clear)).toBeEnabled();
  if(await clear.isVisible()){ await clear.click(); await expect(activate).toBeEnabled(); }
  let writes=0, reads=0, actualUntil:string|null=null;
  await page.route(process.env.E2E_API_URL + '/tutor/ready',async route=>{
    const method=route.request().method();
    if(method==='POST'){
      writes++;
      if(writes===2){
        const response=await route.fetch(); expect(response.status()).toBe(200);
        actualUntil=(await response.json()).until;
      }
      await route.abort(); return;
    }
    if(method==='GET') reads++;
    await route.continue();
  });
  await activate.click();
  await expect(panel.getByRole('alert')).toHaveText('Изменение не подтверждено.');
  await expect(activate).toBeEnabled();
  await expect(panel.getByText('Активна',{exact:true})).toHaveCount(0);
  expect(writes).toBe(1); expect(reads).toBeGreaterThanOrEqual(1);
  await activate.click();
  await expect(clear).toBeEnabled();
  await expect(panel.getByText('Активна',{exact:true})).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(actualUntil).not.toBeNull();
  expect(await panel.locator('time').getAttribute('datetime')).toBe(actualUntil);
  expect(writes).toBe(2); expect(reads).toBeGreaterThanOrEqual(2);
});
