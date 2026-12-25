import {expect, test} from '@playwright/test';
import {login} from './helpers';

test('binary switch: thumb tracks a drag and commits only its final position; click and Space remain native', async ({page,baseURL}) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо.');
  await login(page,'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const toggle = page.getByRole('switch', {name: /Бесплатное знакомство/});
  const label = page.getByText('Бесплатное знакомство', {exact:true});
  const track = page.locator('.trk-switch-row .switch');
  const minutes = page.getByLabel('Длительность знакомства, минут');
  await expect(toggle).toBeVisible();
  if (await toggle.isChecked()) await label.click();
  await expect(toggle).not.toBeChecked();
  const drag = async (direction: 1|-1, settle: 'commit'|'return'|'outside') => {
    await track.scrollIntoViewIfNeeded();
    const box = (await track.boundingBox())!;
    const start = box.x + box.width*(direction===1 ? .3 : .7);
    const y=box.y+box.height/2;
    await page.mouse.move(start,y);
    await page.mouse.down();
    await page.mouse.move(start+direction*box.width*.34,y,{steps:4});
    await expect(track).toHaveAttribute('data-dragging','');
    await expect(toggle).toHaveAttribute('aria-checked', String(direction===-1));
    const progress = () => track.evaluate(el=>Number((el as HTMLElement).style.getPropertyValue('--switch-progress')));
    if (direction === 1) await expect.poll(progress).toBeGreaterThan(.6); else await expect.poll(progress).toBeLessThan(.4);
    if(settle==='return') await page.mouse.move(start,y,{steps:4});
    if(settle==='outside') await page.mouse.move(start+direction*box.width*.34,y-60);
    await page.mouse.up();
    await expect(track).not.toHaveAttribute('data-dragging','');
  };
  await drag(1,'return'); await expect(toggle).not.toBeChecked();
  await drag(1,'outside'); await expect(toggle).not.toBeChecked();
  await drag(1,'commit'); await expect(toggle).toBeChecked();
  await expect(minutes).toHaveValue('20');
  await drag(-1,'commit'); await expect(toggle).not.toBeChecked();
  await expect(minutes).toHaveCount(0);
  await track.click(); await expect(toggle).toBeChecked();
  await toggle.focus(); await page.keyboard.press('Space'); await expect(toggle).not.toBeChecked();
  await label.click(); await expect(toggle).toBeChecked();
});

// Actual touch in Chromium; WebKit exercises the pointer and keyboard path above.
test('binary switch: swipe on thumb changes the setting, a vertical swipe does not', async ({page,context,browserName,baseURL}) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо.');
  test.skip(browserName!=='chromium', 'CDP provides native touch events');
  test.skip(!await page.evaluate(()=>navigator.maxTouchPoints>0), 'Touch project only');
  await login(page,'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const toggle=page.getByRole('switch',{name:/Бесплатное знакомство/});
  const label=page.getByText('Бесплатное знакомство',{exact:true});
  const track=page.locator('.trk-switch-row .switch');
  await expect(toggle).toBeVisible();
  if(await toggle.isChecked()) await label.click();
  const touch=await context.newCDPSession(page);
  try {
    await track.scrollIntoViewIfNeeded();
    const box=(await track.boundingBox())!, x=box.x+box.width*.3, y=box.y+box.height/2;
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+box.width*.38,y}]});
    await expect(track).toHaveAttribute('data-dragging','');
    await expect(toggle).not.toBeChecked();
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect(toggle).toBeChecked();

    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+box.width*.38,y}]});
    for (const dy of [10,25,55]) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+box.width*.38,y:y-dy}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect(toggle).toBeChecked();
    await expect(track).not.toHaveAttribute('data-dragging','');
  } finally {await touch.detach()}
});
