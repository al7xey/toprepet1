import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test('у отмены видны роли участников независимо от того, кто отменил', async ({page,baseURL}, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Изолированное локальное демо');
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'admin');
  const student = 'Тестовый ученик Александр Константинопольский';
  const tutor = 'Тестовый репетитор Мария Владимировна';
  await page.evaluate(({student,tutor}) => {
    const key='toprepet-mock-v5';
    const state=JSON.parse(localStorage.getItem(key) ?? '{}');
    state.lessons.unshift({...state.lessons[0],id:'cancel-roles-fixture',studentName:student,tutorName:tutor,status:'cancelled',
      start:'2029-01-16T15:00:00Z',cancelledAt:'2029-01-16T13:00:00Z',cancelledBy:'tutor',cancelReason:'Тестовая причина'});
    localStorage.setItem(key,JSON.stringify(state));
  },{student,tutor});
  await page.goto('/admin/cancellations');
  const entry=page.getByRole('article').filter({hasText:student});
  const heading=entry.getByRole('heading', {level:2});
  await expect(heading).toContainText(student);
  await expect(heading).toContainText(tutor);
  await expect(entry.getByText('Отменил репетитор',{exact:true})).toBeVisible();
  await expect(entry.getByText('Менее чем за 4 часа',{exact:true})).toBeVisible();
  await expect(entry.getByText('Причина: Тестовая причина',{exact:true})).toBeVisible();
  await expectNoHorizontalScroll(page);
  if(process.env.TOPREPET_CANCEL_ROLE_PROOF) await entry.screenshot({path:`${process.env.TOPREPET_CANCEL_ROLE_PROOF}-${info.project.name}.png`,animations:'disabled'});
  await expect(heading.getByText('Ученик',{exact:true})).toBeVisible();
  await expect(heading.getByText('Репетитор',{exact:true})).toBeVisible();
  await expect(heading).not.toContainText('→');
});
