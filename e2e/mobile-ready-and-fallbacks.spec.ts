import {test, expect} from '@playwright/test';
import {login,logout} from './helpers';

for (const width of [320,390]) {
  test(`availability durations are equal single-line actions on ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:844});
    await login(page,'tutor');
    await page.goto('/tutor/lessons');
    const card=page.locator('.mr-ready-panel');
    const buttons=card.locator('.mr-ready-actions > button');
    await expect(buttons).toHaveCount(3);
    await expect(buttons.first()).toHaveCSS('white-space','nowrap');
    const geometry=await buttons.evaluateAll(els=>els.map(el=>{
      const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height,scroll:el.scrollWidth-el.clientWidth};
    }));
    expect(Math.max(...geometry.map(r=>r.y))-Math.min(...geometry.map(r=>r.y))).toBeLessThan(1);
    expect(Math.max(...geometry.map(r=>r.w))-Math.min(...geometry.map(r=>r.w))).toBeLessThan(1);
    for(const rect of geometry){expect(rect.h).toBeGreaterThanOrEqual(44);expect(rect.scroll).toBeLessThanOrEqual(0);}
    await card.getByRole('button',{name:'60 минут',exact:true}).click();
    await expect(card.getByText('Включено до',{exact:false})).toBeVisible();
    await card.getByRole('button',{name:'Выключить'}).click();
    await expect(buttons).toHaveCount(3);
  });
}
test('unsupported demo functions provide an honest explanation and direct escape', async ({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Demo lacks these API capabilities; real functions have separate API tests.');
  await login(page,'student');
  await page.goto('/me/practice');
  await expect(page.getByText('План подготовки пока недоступен',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Открыть бесплатные тесты'}).click();
  await expect(page).toHaveURL(/\/learn/);
  await logout(page);
  await login(page,'tutor');
  await page.goto('/tutor/pro-materials');
  await expect(page.getByText('Помощник пока недоступен',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'К материалам',exact:true}).click();
  await expect(page).toHaveURL(/\/tutor\/materials/);
  await page.goto('/tutor/profile/stats');
  await expect(page.getByText('Статистика пока недоступна',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'К анкете',exact:true}).click();
  await expect(page).toHaveURL(/\/tutor\/profile$/);
});
