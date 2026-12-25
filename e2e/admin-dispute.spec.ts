import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Споры: после повтора фокус в очереди; потерянное подтверждение не требует второго решения', async ({ page, browser, baseURL, hasTouch, isMobile }) => {
  test.setTimeout(90_000);
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только изолированный Django с тестовым уроком l-7');
  const message = 'Пятнадцать минут ждали подключения к занятию.';
  await login(page, 'student');
  await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  await page.goto('/me/lessons/l-7/problem');
  await page.getByRole('button', { name: 'Репетитор не пришёл' }).click();
  await page.getByRole('textbox').fill(message);
  await page.getByRole('button', { name: 'Отправить обращение' }).click();
  await expect(page).toHaveURL(/\/me\/disputes\//);
  const id = page.url().split('/disputes/')[1];
  await page.context().clearCookies();
  await login(page, 'tutor');
  await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  await page.goto('/tutor/lessons/l-7');
  await expect(page.getByRole('heading',{name:'Английский язык',exact:true})).toBeVisible();
  await expect(page.locator('main.trh-main:not(.trk-session-state)')).toContainText('Ответьте поддержке.');
  // The lesson details used to arrive above a clickable form and move the submit target.
  let releaseLesson = () => {};
  const waitForLesson = new Promise<void>(resolve => { releaseLesson = resolve; });
  let replyRequests = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url() === api + '/disputes/' + id + '/reply') replyRequests++;
  });
  await page.route(api + '/lessons/l-7', async route => {
    await waitForLesson;
    if (process.env.E2E_DISPUTE_LESSON_UNAVAILABLE === '1') await route.abort('failed');
    else await route.continue();
  }, { times: 1 });
  try {
    await page.getByRole('link', { name: 'Открыть спор' }).click();
    await expect(page).toHaveURL(baseURL + '/tutor/disputes/' + id);
    await expect(page.getByRole('status').filter({ hasText: 'Загружаем данные занятия…' })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    const heading = page.getByRole('heading', { name: 'Спор по уроку' });
    await expect(heading).toBeVisible();
    expect((await heading.boundingBox())?.height).toBeLessThan(72);
    await expectNoHorizontalScroll(page);
  } finally {
    releaseLesson();
  }
  const reply = 'Я ждала в комнате, но не видела ученика.';
  await page.getByRole('textbox').fill(reply);
  await page.getByRole('button', { name: 'Отправить ответ' }).click();
  const replyCard=page.locator('.trk-card').filter({has:page.getByRole('heading',{name:'Ответ репетитора',exact:true,level:2})});
  await expect(replyCard.getByText(reply,{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Что дальше'}).getByRole('heading',{name:'Вы ответили',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Ответ репетитора',exact:true})).toHaveCount(1);
  if(process.env.UX_EVIDENCE)await page.screenshot({path:process.env.UX_EVIDENCE+'/dispute-'+test.info().project.name+'.png',fullPage:true});
  expect(replyRequests).toBe(1);
  await page.goto('/tutor/lessons/l-7');
  await expect(page.locator('main.trh-main:not(.trk-session-state)')).toContainText('Поддержка рассматривает обращение.');
  await expect(page.locator('main.trh-main:not(.trk-session-state)')).not.toContainText('Ответьте поддержке.');
  await page.context().clearCookies();
  await login(page, 'admin');
  await expect(page.getByRole('tab', { name: /Открытые/ })).toBeVisible();
  await page.route(api + '/admin/disputes', route => route.abort('failed'), { times: 1 });
  await page.goto('/admin/disputes');
  const queue = page.getByRole('tab', { name: /Открытые/ });
  await page.getByRole('button', { name: 'Повторить', exact: true }).press('Enter');
  const card = page.locator('.trk-card').filter({ hasText: message });
  await expect(card).toContainText(reply);
  await expect(queue).toBeFocused();
  await expect(queue).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalScroll(page);

  const dialog = page.getByRole('dialog');
  const tutor = card.getByRole('button', { name: 'Решить в пользу репетитора' });
  await tutor.press('Enter');
  await expect(dialog).toContainText('TopRepet не переводит деньги');
  await expect(dialog.getByRole('button', { name: 'Подтвердить' })).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Escape');
  await expect(tutor).toBeFocused();
  const second = await page.context().newPage();
  await second.goto('/admin/disputes');
  await second.getByRole('button', { name: 'Решить в пользу репетитора' }).press('Enter');
  await expect(second.getByRole('dialog')).toBeVisible();
  let requests = 0;
  let committed = '';
  await page.route(api + '/admin/disputes/' + id + '/resolve', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    if (++requests === 2) {
      // The server saves the decision; only its response gets lost.
      const response = await route.fetch();
      committed = (await response.json()).status;
    }
    await route.abort('failed');
  });
  await card.getByRole('button', { name: 'Решить в пользу ученика' }).press('Enter');
  const confirm = dialog.getByRole('button', { name: 'Подтвердить' });
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(confirm).toBeEnabled();
  await confirm.press('Enter');
  await expect.poll(() => committed).toBe('resolved_refund');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Спор уже решён. В пользу ученика')).toBeVisible();
  await expect(queue).toBeFocused();
  await expect(card).toHaveCount(0);
  await page.getByRole('tab', { name: 'Решённые' }).press('Enter');
  await expect(card).toContainText('Решение в пользу ученика');
  await page.reload();
  await expect(card).toContainText('Оплату и возврат согласуйте напрямую.');
  await expect(card.getByRole('button', { name: /Решить в пользу/ })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  expect(requests).toBe(2);

  // The competing tab must show the real outcome, never the opposite choice.
  await second.getByRole('button', { name: 'Подтвердить' }).press('Enter');
  await expect(second.getByText('Спор уже решён. В пользу ученика')).toBeVisible();
  await expect(second.getByRole('dialog')).toHaveCount(0);
  await second.getByRole('tab', { name: 'Решённые' }).press('Enter');
  await expect(second.locator('.trk-card').filter({ hasText: message })).toContainText('Решение в пользу ученика');
  await second.close();

  // The lesson itself stays “disputed” even when the case is closed.
  for (const role of ['student', 'tutor'] as const) {
    const participant = await browser.newPage({ baseURL, viewport: page.viewportSize(), hasTouch, isMobile, reducedMotion: 'reduce' });
    await login(participant, role);
    await expect(participant.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
    await participant.goto((role === 'student' ? '/me' : '/tutor') + '/lessons/l-7');
    await expect(participant.getByText('Спор решён в пользу ученика.', { exact: true })).toBeVisible();
    await expect(participant.locator('main.trh-main:not(.trk-session-state)')).not.toContainText(/Ответьте поддержке|Разбираемся|открыт спор/);
    await expectNoHorizontalScroll(participant);
    await participant.getByRole('link', { name: 'Открыть спор' }).press('Enter');
    await expect(participant.locator('main.trh-main:not(.trk-session-state)')).toContainText('Решение в пользу ученика.');
    await expect(participant.locator('main textarea')).toHaveCount(0);
    await expect(participant.locator('.trk-card').filter({has:participant.getByRole('heading',{name:'Ответ репетитора',exact:true,level:2})}).getByText(reply,{exact:true})).toBeVisible();
    await expect(participant.getByRole('region',{name:'История обращения'}).getByRole('heading',{name:role==='tutor'?'Вы ответили':'Репетитор ответил',exact:true})).toBeVisible();
    await participant.close();
  }
});
