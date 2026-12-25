import {expect, test} from '@playwright/test';

const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
for (const width of [1440, 768, 390]) test('Число отзывов рядом с рейтингом публичной анкеты · '+width, async ({page, baseURL, browserName}) => {
  test.skip(!loopback.test(baseURL ?? '') || Boolean(process.env.E2E_API_URL), 'Only local public static demo');
  await page.context().route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.setViewportSize({width, height: 900});
  await page.goto('/teachers/ekaterina-morozova');
  const name = page.getByRole('heading', {name:'Екатерина Морозова', exact:true});
  await expect(name).toBeVisible();
  await expect(page.getByRole('button', {name:'Расписание',exact:true})).toBeVisible();
  const rating = page.getByRole('button', {name:'Отзывы: 5,0 из 5, 1 отзыв'});
  await expect(rating.getByText('5,0 из 5',{exact:true})).toBeVisible();
  await expect(rating.getByText('1 отзыв',{exact:true})).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.trh-pf-photo img').evaluate(async (img:HTMLImageElement) => { await img.decode(); });
  const geometry = await rating.evaluate(el => {
    const score = el.querySelector('span:first-child')!, count = el.querySelector('span:last-child')!;
    const a=score.getBoundingClientRect(),b=count.getBoundingClientRect(),r=el.getBoundingClientRect();
    const row=el.parentElement!.getBoundingClientRect(), title=el.parentElement!.querySelector('h1')!.getBoundingClientRect();
    return {height:(el as HTMLElement).offsetHeight, width:(el as HTMLElement).offsetWidth,
      scoreSize:parseFloat(getComputedStyle(score).fontSize),countSize:parseFloat(getComputedStyle(count).fontSize),
      inside:a.left>=r.left-1&&b.right<=r.right+1&&a.top>=r.top-1&&b.bottom<=r.bottom+1,
      separate:b.top>=a.bottom-1, contained:r.right<=row.right+1, titleDisjoint:title.right<=r.left+1||title.bottom<=r.top+1};
  });
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.height).toBeLessThanOrEqual(46);
  expect(geometry.countSize).toBeLessThan(geometry.scoreSize);
  expect(geometry.inside&&geometry.separate&&geometry.contained&&geometry.titleDisjoint).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  console.log('rating',width,JSON.stringify(geometry));
  if(process.env.PROFILE_RATING_PROOF) await page.screenshot({path:process.env.PROFILE_RATING_PROOF+'/public-review-header-after-'+width+'-'+browserName+'.png',animations:'disabled'});
  // Public in-page navigation only: no message, slot, registration or submission.
  await rating.click();
  const review = page.getByRole('region',{name:'Отзывы',exact:true});
  await expect(review).toBeInViewport();
  await expect(review.getByText('1 отзыв',{exact:true})).toBeVisible();
  await page.goto('/teachers/anna-sokolova');
  await expect(page.getByRole('heading',{name:'Анна Соколова',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Расписание',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/^Отзывы:/})).toHaveCount(0);
  await expect(page.getByText('Пока нет отзывов',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if(process.env.PROFILE_RATING_PROOF) await page.screenshot({path:process.env.PROFILE_RATING_PROOF+'/public-review-zero-'+width+'-'+browserName+'.png',animations:'disabled'});
});
