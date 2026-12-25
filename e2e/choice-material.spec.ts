import { expect, test, type Locator } from '@playwright/test';
import { login } from './helpers';

test.beforeEach(({baseURL}) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальные демонстрационные данные');
});

const sizes = [{width:320,height:568},{width:390,height:844},{width:1440,height:900}];
const paint = (item: Locator) => item.evaluate(el => {
  const css = getComputedStyle(el);
  return { image: css.backgroundImage, outline: css.outlineStyle, shadow: css.boxShadow, weight: Number(css.fontWeight), width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight };
});
async function screenshot(item: Locator, name: string) {
  const dir = process.env.TOPREPET_CHOICE_PROOF;
  if (!dir) return;
  await item.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
  await item.page().evaluate(() => document.fonts.ready);
  await item.page().screenshot({path: `${dir}/${name}.png`,animations:'disabled'});
}
const graphite=/rgba?\(\s*105,\s*105,\s*111(?:,\s*1)?\)/;
// The existing 200ms optical edge-color transition is allowed to settle;
// geometry and actual selection are checked separately without a sleep.
async function selectedPaint(item:Locator) {
  await expect.poll(async()=> (await paint(item)).shadow).toMatch(graphite);
  return paint(item);
}
function expectSelectedMaterial(active: Awaited<ReturnType<typeof paint>>, neighbor: Awaited<ReturnType<typeof paint>>) {
  expect(active.image).toMatch(/linear-gradient.*rgba\(/);
  expect(active.image).not.toBe(neighbor.image);
  const colors=[...active.image.matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/g)];
  expect(colors.length).toBeGreaterThanOrEqual(2);
  expect(colors.every(([,r,g,b])=>r===g&&g===b)).toBe(true);
  expect(active.outline).toBe('none');
  expect(active.shadow).toMatch(graphite);
  expect(active.shadow).toMatch(/\b1px inset\b/);
  expect((active.shadow.match(/inset/g)??[]).length).toBe(1);
  expect(neighbor.shadow).not.toMatch(graphite);
}
function expectSelected(active: Awaited<ReturnType<typeof paint>>, neighbor: Awaited<ReturnType<typeof paint>>) {
  expectSelectedMaterial(active,neighbor);
  expect(active.weight).toBeGreaterThanOrEqual(700);
}
for (const size of sizes) {
  test(`Выбранный предмет ${size.width}: один нейтральный внутренний край`, async ({page, browserName, isMobile}) => {
    await page.setViewportSize(size);
    await page.goto('/me/requests/new');
    const group = page.locator('.trk-option-chips').first();
    const first = group.getByRole('button',{name:'Математика',exact:true});
    const second = group.getByRole('button',{name:'Русский язык',exact:true});
    await expect(first).toBeVisible();
    const geometry = await paint(first);
    if (size.width < 761 && isMobile) await first.tap(); else await first.click();
    await expect(first).toHaveAttribute('aria-pressed','true');
    const selected = await selectedPaint(first);
    await screenshot(group, `chips-${size.width}-${browserName}`);
    expectSelected(selected, await paint(second));
    expect(selected.width).toBe(geometry.width);
    expect(selected.height).toBe(geometry.height);
    await second.click();
    await expect(first).toHaveAttribute('aria-pressed','false');
    await expect(second).toHaveAttribute('aria-pressed','true');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(second).toBeFocused();
    await expect(second).toHaveCSS('outline-style','solid');
    await expect(second).toHaveCSS('box-shadow','none');
    await page.emulateMedia({contrast:'more'});
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed','true');
    await expect(first).toHaveCSS('outline-style','solid');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  });
  test(`Выбор даты и времени ${size.width}: нейтральное стекло и один выбранный край`, async ({page,browserName}) => {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
    await page.goto('/teachers/');
    await page.locator('a.tutor-card').filter({hasText:'Анна Соколова'}).click();
    await page.getByRole('button',{name:'Расписание',exact:true}).click();
    const schedule = page.getByRole('region',{name:'Расписание занятий'});
    const dates = schedule.getByRole('tab',{disabled:false});
    const first = dates.first(), second=dates.nth(1);
    await expect(first).toBeVisible();
    const original = await paint(second);
    await second.click();
    await expect(second).toHaveAttribute('aria-selected','true');
    const dateStyle = await selectedPaint(second);
    const hours=schedule.getByRole('tabpanel').getByRole('button',{disabled:false});
    const hour=hours.first();
    await hour.click();
    await expect(hour).toHaveAttribute('aria-pressed','true');
    const activeHour=await selectedPaint(hour);
    await screenshot(schedule,`calendar-${size.width}-${browserName}`);
    expectSelected(dateStyle,await paint(first));
    expectSelected(activeHour,await paint(hours.nth(1)));
    expect(dateStyle.width).toBe(original.width);
    expect(dateStyle.height).toBe(original.height);
    for(const style of [dateStyle,activeHour]) expect((style.shadow.match(/inset/g)??[]).length).toBe(1);
    await second.press('Home');
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute('aria-selected','true');
    await expect(first).toHaveCSS('outline-style','solid');
    await expect(first).toHaveCSS('box-shadow','none');
    await page.emulateMedia({contrast:'more'});
    await hour.click();
    await expect(hour).toHaveCSS('outline-style','solid');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  });
}

test('Фильтр каталога: выбранный предмет и примененный фильтр имеют тот же материал', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/teachers/');
  const trigger=page.getByRole('button',{name:'Предмет',exact:true});
  const before=await paint(trigger);
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Предмет',exact:true});
  const subject=dialog.getByRole('button',{name:'Математика',exact:true});
  const neighbor=dialog.getByRole('button',{name:'Русский язык',exact:true});
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed','true');
  expectSelected(await selectedPaint(subject),await paint(neighbor));
  await dialog.getByRole('button',{name:'Применить',exact:true}).click();
  await expect(page).toHaveURL(/subject=/);
  const applied=page.locator('.trh-chips .chipf.on').filter({hasText:'Предмет'});
  await expect(applied).toBeVisible();
  const appliedStyle=await selectedPaint(applied);
  expectSelectedMaterial(appliedStyle,await paint(page.locator('.trh-chips .chipf:not(.on)').first()));
  expect(appliedStyle.weight).toBe(before.weight);
  expect(appliedStyle.width).toBe(before.width);
  expect(appliedStyle.height).toBe(before.height);
  await expect(applied).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(applied).toBeFocused();
  await expect(applied).toHaveCSS('outline-style','solid');
  await applied.click();
  await expect(subject).toHaveAttribute('aria-pressed','true');
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed','false');
  await dialog.getByRole('button',{name:'Применить',exact:true}).click();
  await expect(page).not.toHaveURL(/subject=/);
});
test('Календарь репетитора: выбранный день виден без изменения размеров, высокий контраст сохраняется', async ({page}) => {
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab',{name:'Даты',exact:true}).click();
  const day=page.getByRole('button',{name:/^16 января/});
  const next=page.getByRole('button',{name:/^17 января/});
  await expect(day).toBeVisible();
  const initial=await paint(day);
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed','true');
  const selected=await selectedPaint(day);
  expectSelectedMaterial(selected,await paint(next));
  expect(selected.width).toBe(initial.width);
  expect(selected.height).toBe(initial.height);
  await next.click();
  await expect(next).toHaveAttribute('aria-pressed','true');
  // The month has one roving Tab stop; arrow keys move focus without selecting.
  await next.press('ArrowLeft');
  await expect(day).toBeFocused();
  await expect(next).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Enter');
  await expect(day).toHaveAttribute('aria-pressed','true');
  await expect.poll(() => day.evaluate(el => {
    const lens=el.parentElement!.querySelector('.trk-choice-optic')!.getBoundingClientRect();
    const box=el.getBoundingClientRect();
    return Math.hypot(lens.x+lens.width/2-box.x-box.width/2,lens.y+lens.height/2-box.y-box.height/2);
  })).toBeLessThan(2);
  await page.emulateMedia({contrast:'more'});
  await next.click();
  await expect(next).toHaveAttribute('aria-pressed','true');
  await expect(next).toHaveCSS('outline-style','solid');
});
