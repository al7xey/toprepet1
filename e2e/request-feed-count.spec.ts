import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test('лента заявок показывает число карточек для текущего предмета', async ({page,baseURL}, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Изолированное локальное демо');
  const origin=new URL(baseURL!).origin;
  await page.route(url=>/^https?:$/.test(url.protocol) && url.origin!==origin,route=>route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'student');
  await page.goto('/requests');
  const feed=page.locator('.p-request-feed');
  const filter=feed.getByRole('combobox',{name:'Предмет',exact:true});
  const status=feed.getByRole('status');
  const proof=process.env.TOPREPET_FEED_COUNT_PROOF;
  const counts:string[]=[];
  const current=async (name:string, number:number)=>{
    await expect(feed.getByRole('article')).toHaveCount(number);
    if(!number) await expect(feed.getByText('Заявок по этому предмету нет',{exact:true})).toBeVisible();
    if(proof) await page.screenshot({path:`${proof}-${info.project.name}-${name}.png`,animations:'disabled'});
    counts.push(await status.count() ? (await status.innerText()).replace(/\s+/g,' ').trim() : '');
  };
  await current('all',3);
  await filter.selectOption('Математика');
  await current('math',1);
  const grid = feed.locator('.trk-list');
  const listWidth = (await grid.boundingBox())!.width;
  if (listWidth >= 810) {
    const cardWidth = (await grid.getByRole('article').boundingBox())!.width;
    expect(cardWidth / listWidth).toBeGreaterThan(.98);
  }
  await filter.selectOption('Английский язык');
  await current('english',2);
  await filter.selectOption('Физика');
  await current('empty',0);
  await feed.getByRole('button',{name:'Сбросить фильтр',exact:true}).press('Enter');
  await expect(filter).toBeFocused();
  await current('reset',3);
  await expectNoHorizontalScroll(page);
  expect(counts).toEqual(['В списке: 3 заявки','В списке: 1 заявка','В списке: 2 заявки','В списке: 0 заявок','В списке: 3 заявки']);
});
