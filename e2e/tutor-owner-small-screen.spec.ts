import { expect, test } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

test.skip(Boolean(process.env.E2E_API_URL), 'Только синтетическая демо-анкета');
test('анкета владельца: действия в одну строку, описание на всю ширину и один заголовок шага', async ({page}) => {
  await page.setViewportSize({width:320,height:844});
  await login(page,'tutor');
  await page.getByRole('heading',{name:'Профиль',exact:true}).waitFor();
  await page.goto('/tutor/profile');
  const actions=page.locator('.p-owner-actions .btn');
  await expect(actions).toHaveCount(4);
  await page.evaluate(()=>document.fonts.ready);
  for (const action of await actions.all()) {
    expect(await action.evaluate(el=>{
      const r=document.createRange();r.selectNodeContents(el);
      return new Set([...r.getClientRects()].filter(x=>x.width&&x.height).map(x=>Math.round(x.top))).size;
    })).toBe(1);
    expect(await action.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const header=page.locator('.p-owner-summary');
  const headline=header.locator('.trk-preview-head p');
  const badge=header.getByText('Бесплатное знакомство',{exact:true});
  await expect(headline).toBeVisible();
  expect((await headline.boundingBox())!.width).toBeCloseTo((await header.boundingBox())!.width,0);
  expect((await badge.boundingBox())!.height).toBeLessThan(35);
  await expectNoHorizontalScroll(page);
  await page.getByRole('link',{name:'Редактировать анкету',exact:true}).click();
  await expect(page.getByRole('heading',{name:'О себе',exact:true})).toBeVisible();
  await expect(page.locator('.trk-progress .mini')).toHaveText('Шаг 1 из 5');
  await expectNoHorizontalScroll(page);
});
