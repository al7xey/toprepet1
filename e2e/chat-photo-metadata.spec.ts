import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test('время и статус сообщения не закрывают пиксели учебного фото', async ({page,baseURL}, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Изолированное локальное демо');
  const origin=new URL(baseURL!).origin;
  await page.route(url=>/^https?:$/.test(url.protocol) && url.origin!==origin,route=>route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'student');
  await page.evaluate(() => {
    const key='toprepet-mock-v5';
    const state=JSON.parse(localStorage.getItem(key) ?? '{}');
    const history=state.messages.filter((m:{conversationId:string})=>m.conversationId==='c-1');
    const other=history.find((m:{authorId:string})=>m.authorId && m.authorId!==state.sessionUserId).authorId;
    const canvas=document.createElement('canvas');
    canvas.width=308; canvas.height=150;
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='#eef4ff'; ctx.fillRect(0,0,308,150);
    ctx.fillStyle='#282943'; ctx.font='bold 21px sans-serif';
    ctx.fillText('Учебное условие',16,40);
    ctx.font='18px sans-serif';
    ctx.fillText('Найдите процент от числа.',16,78);
    ctx.textAlign='right'; ctx.fillText('Ответ: 25%',300,141);
    const imageUrl=canvas.toDataURL('image/png');
    for(const [index,authorId,text] of [[0,other,''],[1,state.sessionUserId,''],[2,state.sessionUserId,'Пояснение к фото']] as const){
      state.messages.push({id:'synthetic-photo-'+index,conversationId:'c-1',kind:'photo',authorId,text,read:true,at:new Date(Date.parse('2029-01-15T10:01:00Z')+index*60000).toISOString(),imageUrl});
    }
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/me/chats/c-1');
  const scopes=[
    {name:'received',bubble:page.locator('.tg-msg.has-photo.in:not(.has-caption)')},
    {name:'sent',bubble:page.locator('.tg-msg.has-photo.out:not(.has-caption)')},
    {name:'caption',bubble:page.locator('.tg-msg.has-photo.out.has-caption').filter({hasText:'Пояснение к фото'})},
  ];
  const overlaps:number[]=[];
  for(const {name,bubble} of scopes){
    const image=bubble.getByRole('img',{name:'Фото в сообщении'}), meta=bubble.locator('.tg-message-body small');
    await image.scrollIntoViewIfNeeded();
    await expect.poll(()=>image.evaluate((node:HTMLImageElement)=>node.complete&&node.naturalWidth===308)).toBe(true);
    await expect(meta).toBeVisible();
    if(name!=='received') await expect(meta.getByText('Прочитано',{exact:true})).toHaveCount(1);
    const picture=(await image.boundingBox())!, stamp=(await meta.boundingBox())!;
    overlaps.push(picture.y+picture.height-stamp.y);
    if(process.env.TOPREPET_CHAT_PHOTO_PROOF) await bubble.screenshot({path:`${process.env.TOPREPET_CHAT_PHOTO_PROOF}-${info.project.name}-${name}.png`,animations:'disabled'});
  }
  await expectNoHorizontalScroll(page);
  for(const overlap of overlaps) expect(overlap).toBeLessThanOrEqual(0.5);
});
