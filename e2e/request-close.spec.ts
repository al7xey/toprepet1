import { expect, test } from '@playwright/test';
import { ACCOUNTS, expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('Снятие заявки: не теряем отклик, подтверждение и вкладку архива', async ({
  page,
  request,
  baseURL,
}, info) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(
    Boolean(api) &&
      (process.env.E2E_NEW_PHASE !== 'request-close' ||
        !local.test(api ?? '') ||
        !local.test(baseURL ?? '')),
    'Только одноразовый Django и тестовые аккаунты',
  );

  await login(page, 'student');
  let id = 'r-1';
  const reply = 'Начнём с диагностики';
  let attempts = 0;
  if (api) {
    // Each viewport needs a fresh open request and a real existing reply.
    const headers = { Origin: baseURL! };
    const submission = await page.request.post(api + '/requests', {
      headers,
      data: {
        subject: 'Английский язык',
        goal: 'Экзамен',
        level: '9 класс',
        description: 'Готовлюсь к ОГЭ: ' + info.project.name,
      },
    });
    expect(submission.status()).toBe(201);
    id = (await submission.json()).id;
    expect(
      (
        await request.post(api + '/auth/login', {
          headers,
          data: { email: ACCOUNTS.tutor, password: 'demo' },
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await request.post(api + '/requests/' + id + '/responses', {
          headers,
          data: { price: 1800, message: reply },
        })
      ).status(),
    ).toBe(201);

    await page.route(api + '/requests/' + id + '/close', async (route) => {
      // First the request never reaches Django. Then only its response is lost.
      attempts++;
      if (attempts === 2) expect((await route.fetch()).ok()).toBe(true);
      await route.abort('failed');
    });
  }

  await page.goto('/me/requests');
  const link = page.locator('a[href="/me/requests/' + id + '"]');
  await link.press('Enter');
  const existingReply = page.getByText(reply);
  await expect(existingReply).toBeVisible();
  const close = page.getByRole('button', {
    name: 'Снять с публикации',
    exact: true,
  });
  const dialog = page.getByRole('dialog', {
    name: 'Снять заявку с публикации?',
  });
  const confirm = dialog.getByRole('button', { name: 'Снять', exact: true });
  await close.press('Enter');
  await expect(dialog).toContainText('Уже полученные отклики останутся здесь');
  await expect(confirm).not.toBeFocused();
  const cancel = dialog.getByRole('button', { name: 'Не сейчас' });
  const a = (await cancel.boundingBox())!;
  const b = (await confirm.boundingBox())!;
  expect(Math.min(a.height, b.height)).toBeGreaterThanOrEqual(48);
  expect(
    Math.max(b.x - a.x - a.width, b.y - a.y - a.height),
  ).toBeGreaterThanOrEqual(8);
  await expect(confirm).toBeInViewport();
  await expectNoHorizontalScroll(page);
  if (api) {
    await confirm.press('Enter');
    await expect(dialog.getByRole('alert')).toBeInViewport();
    await expect(confirm).toBeEnabled();
    await expectNoHorizontalScroll(page);
    expect(attempts).toBe(1);
  }
  await page.keyboard.press('Escape');
  await expect(close).toBeFocused();
  await close.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await confirm.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Закрыта', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Заявка', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Заявка', exact: true }),
  ).toBeInViewport();
  await expect(close).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(existingReply).toBeVisible();
  await expect(page.getByText('Закрыта', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Принять и написать' }),
  ).toHaveCount(0);
  const back = page
    .locator('.trk-pagehead')
    .getByRole('link', { name: 'Мои заявки', exact: true });
  await expect(back).toHaveAttribute('href', '/me/requests?status=closed');
  await back.press('Enter');
  const archive = page.getByRole('tab', { name: 'Закрытые' });
  await expect(archive).toHaveAttribute('aria-selected', 'true');
  await expect(link).toBeVisible();
  await archive.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Текущие' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(link).toHaveCount(0);
  await page.getByRole('tab', { name: 'Текущие' }).press('ArrowRight');
  await expect(link).toBeVisible();
  await expect(page).toHaveURL(/\/me\/requests\?status=closed$/);
  // A second reload after pushState/replaceState crashes WebKit 2215 even on
  // plain HTML. Reopen this exact link in a fresh tab, then reload the archive.
  const reopened = await page.context().newPage();
  await reopened.goto(page.url());
  const archived = reopened.locator('a[href="/me/requests/' + id + '"]');
  await expect(archived).toBeVisible();
  await reopened.reload();
  await expect(reopened.getByRole('tab', { name: 'Закрытые' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(archived).toBeVisible();
  await expectNoHorizontalScroll(reopened);
  // A compatible archive subfilter survives opening a closed record, and a
  // direct detail link also knows to return to the archive without history state.
  const filtered = await page.context().newPage();
  await filtered.goto('/me/requests?status=closed&result=closed');
  await filtered.locator('a[href="/me/requests/' + id + '"]').click();
  await expect(filtered.locator('.trk-pagehead').getByRole('link',{name:'Мои заявки',exact:true}))
    .toHaveAttribute('href','/me/requests?status=closed&result=closed');
  await filtered.close();
  const deepLink = await page.context().newPage();
  await deepLink.goto('/me/requests/' + id);
  await expect(deepLink.getByText('Закрыта',{exact:true})).toBeVisible();
  await expect(deepLink.locator('.trk-pagehead').getByRole('link',{name:'Мои заявки',exact:true}))
    .toHaveAttribute('href','/me/requests?status=closed');
  await deepLink.close();
  if (api) expect(attempts).toBe(2);
});

if (!process.env.E2E_API_URL)
  test('Истёкшую в открытой вкладке заявку нельзя превратить в снятую вручную', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'));
    await login(page, 'student');
    await page.goto('/me/requests/r-1');
    await page
      .getByRole('button', { name: 'Снять с публикации', exact: true })
      .click();
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Снять', exact: true })
      .click();
    await expect(page.getByText('Срок истёк', { exact: true })).toBeVisible();
    await expect(page.getByText('Заявка снята с публикации')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Срок истёк', { exact: true })).toBeVisible();
  });
