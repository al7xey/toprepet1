import { expect, test, type Locator, type Page } from '@playwright/test';
import { login } from './helpers';

const center = async (item: Locator) => {
  const box = await item.boundingBox();
  if (!box) throw new Error('Missing visible gesture target');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
async function mouseDrag(page: Page, from: Locator, to: Locator, during: () => Promise<void>) {
  const a = await center(from), b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, {steps: 8});
  await during();
  await page.mouse.up();
}

test('Registration: click, horizontal drag and keyboard select the same role without premature change', async ({page}) => {
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:844});
    await page.goto('/signup/');
    const roles = page.getByRole('tablist');
    const student = roles.getByRole('tab',{name:'Хочу учиться'});
    const tutor = roles.getByRole('tab',{name:'Хочу преподавать'});
    await student.click();
    await mouseDrag(page,student,tutor,async()=>{
      await expect(student).toHaveAttribute('aria-selected','true');
      await expect(roles).toHaveClass(/is-dragging/);
      const lens=roles.locator('.trk-seg-pill');
      const [a,b]=await Promise.all([center(lens),center(tutor)]);
      expect(Math.abs(a.x-b.x)).toBeLessThan(3);
    });
    await expect(tutor).toHaveAttribute('aria-selected','true');
    await mouseDrag(page,tutor,student,async()=>await expect(tutor).toHaveAttribute('aria-selected','true'));
    await expect(student).toHaveAttribute('aria-selected','true');
    await student.focus();
    await page.keyboard.press('ArrowRight');
    await expect(tutor).toHaveAttribute('aria-selected','true');
    await expect(tutor).toBeFocused();
  }
});

test('Public desktop lens reaches a nonadjacent destination directly', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const nav=page.getByRole('navigation',{name:'Разделы сайта'});
  const first=nav.getByRole('link',{name:'Репетиторы',exact:true});
  const last=nav.getByRole('link',{name:'Тесты',exact:true});
  await mouseDrag(page,first,last,async()=>{
    await expect(nav).toHaveAttribute('data-dragging','');
    await expect(nav.locator('a[aria-current]')).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });
  await expect(page).toHaveURL(/\/learn\/?$/);
});

test('Actual touchscreen role swipe does not need a tap to choose', async ({page,context,browserName}) => {
  test.skip(browserName!=='chromium','Native touch motion requires CDP');
  await page.setViewportSize({width:390,height:844});
  await page.goto('/signup/');
  const roles=page.getByRole('tablist'), first=roles.getByRole('tab',{name:'Хочу учиться'}), last=roles.getByRole('tab',{name:'Хочу преподавать'});
  const a=await center(first), b=await center(last);
  const cdp=await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:(a.x+b.x)/2,y:a.y}]});
  await expect(roles).toHaveClass(/is-dragging/);
  await expect(first).toHaveAttribute('aria-selected','true');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[b]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(last).toHaveAttribute('aria-selected','true');
  await cdp.detach();
});

test('Tutor schedule: move directly between first and last, then a short drag stays on current choice', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await login(page,'tutor');
  await page.goto('/tutor/schedule');
  const tabs=page.getByRole('tablist');
  const first=tabs.getByRole('tab',{name:'Записи'});
  const last=tabs.getByRole('tab',{name:'Даты'});
  await mouseDrag(page,first,last,async()=>await expect(first).toHaveAttribute('aria-selected','true'));
  await expect(last).toHaveAttribute('aria-selected','true');
  await expect(page).toHaveURL(/[?&]view=dates/);
  const a=await center(last);
  await page.mouse.move(a.x,a.y);
  await page.mouse.down();
  await page.mouse.move(a.x-26,a.y,{steps:5});
  await page.mouse.up();
  await expect(last).toHaveAttribute('aria-selected','true');
  await expect(page).toHaveURL(/[?&]view=dates/);
});

test('Authenticated vertical desktop lens moves across several destinations', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await login(page,'student');
  await page.goto('/teachers/');
  const nav=page.getByRole('navigation',{name:'Разделы кабинета'});
  const first=nav.getByRole('link',{name:'Поиск',exact:true});
  const last=nav.getByRole('link',{name:'Занятия',exact:true});
  await mouseDrag(page,first,last,async()=>{
    await expect(nav).toHaveAttribute('data-dragging','');
    await expect(page).toHaveURL(/\/teachers\/?$/);
  });
  await expect(page).toHaveURL(/\/me\/lessons\/?$/);
});

test('Compact menu vertical pointer drag commits once; releasing beyond the menu cancels',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const button=page.getByRole('button',{name:'Открыть меню'});
  await button.click();
  const nav=page.getByRole('navigation',{name:'Меню',exact:true});
  const first=nav.getByRole('link',{name:'Главная',exact:true});
  const last=nav.getByRole('link',{name:'Тесты',exact:true});
  const a=await center(first), b=await center(last);
  await page.mouse.move(a.x,a.y);
  await page.mouse.down();
  await page.mouse.move(b.x,b.y,{steps:6});
  await expect(nav).toHaveAttribute('data-dragging','');
  await page.mouse.move(1,b.y+80,{steps:4});
  await page.mouse.up();
  await expect(page).toHaveURL(/\/$/);
  await expect(nav).toBeVisible();
  await expect(first).toHaveAttribute('aria-current','page');
  await mouseDrag(page,first,last,async()=>await expect(page).toHaveURL(/\/$/));
  await expect(page).toHaveURL(/\/learn\/?$/);
  await expect(nav).toHaveCount(0);
});
