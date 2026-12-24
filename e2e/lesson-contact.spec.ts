import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TRD-200/212: из уведомления о занятии открывается прежняя переписка, даже если анкета скрыта', async ({
  page,
  browser,
  baseURL,
}) => {
  const api = process.env.E2E_API_URL;
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(
    !local.test(baseURL ?? '') ||
      (!!api &&
        (process.env.E2E_NEW_PHASE !== 'lesson-contact' || !local.test(api))),
    'Изолированный локальный Django, один worker',
  );
  const owner = api
    ? await browser.newPage({ baseURL, viewport: page.viewportSize() })
    : await page.context().newPage();
  const newConversationsOrMessages: string[] = [];
  if (api) page.context().on('request', request => {
    const url = new URL(request.url());
    if (url.origin === api && request.method() === 'POST'
      && /^\/(?:me\/)?conversations(?:\/[^/]+\/messages)?\/?$/.test(url.pathname)) {
      newConversationsOrMessages.push(url.pathname);
    }
  });
  await login(owner, 'tutor');
  await owner.goto('/tutor/profile');
  await owner
    .getByRole('button', { name: 'Скрыть анкету', exact: true })
    .click();
  await owner
    .getByRole('dialog')
    .getByRole('button', { name: 'Скрыть анкету', exact: true })
    .click();
  const summary = page.locator('.trk-lesson-summary');
  const profile = summary.getByRole('link', { name: 'Анкета', exact: true });
  const chat = summary.getByRole('link', { name: 'Открыть переписку' });
  try {
    await expect(owner.getByText('Показ приостановлен')).toBeVisible();
    if (!api) await logout(owner);
    await login(page, 'student');
    await page.goto('/me/notifications');
    const row = page.locator('a.mr-note-row[href="/me/lessons/l-1"]');
    await row.press('Enter');
    await expect(page).toHaveURL(/\/me\/lessons\/l-1$/);
    await expect(summary).toContainText('Екатерина Морозова');
    await page.reload();
    await expect(summary).toContainText('Екатерина Морозова');
    await expect(
      page.getByRole('link', { name: 'К уведомлениям', exact: true }),
    ).toHaveAttribute('href', '/me/notifications');
    await expect(summary.getByText('Анкета сейчас недоступна')).toBeVisible();
    await expect(profile).toHaveCount(0);
    await expect(chat).toHaveAttribute('href', '/me/chats/c-1');
    await expect(chat).toHaveClass(/btn-primary/);
    await expect(chat.locator('svg')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await chat.focus();
    await expect(chat).toBeFocused();
    await expect(chat).toBeInViewport();
    // WebKit's DOMRect and elementFromPoint can use different spaces under root zoom.
    // Probe the visible centre with a real pointer without scrolling the target into place.
    const box = await chat.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const hit = await chat.evaluateHandle(element => {
      const probe: { matched: boolean | null } = { matched: null };
      document.addEventListener('mousemove', event => {
        probe.matched = event.target instanceof Node && element.contains(event.target);
      }, { capture: true, once: true });
      return probe;
    });
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect.poll(() => hit.evaluate(probe => probe.matched)).toBe(true);
    await hit.dispose();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/me\/chats\/c-1$/);
    await expect(page.locator('.tg-main')).toContainText(
      'Отлично, тогда до четверга!',
    );
    await expect(page.locator('.tg-head a[href*="/teachers/"]')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  } finally {
    if (!api) {
      await logout(owner);
      await login(owner, 'tutor');
      await owner.goto('/tutor/profile');
    }
    await owner.getByRole('button', { name: 'Возобновить показ' }).click();
    await expect(
      owner.getByText('Видна ученикам', { exact: true }),
    ).toBeVisible();
    if (!api) await logout(owner);
    await owner.close();
  }
  // Direct entry after publication is independent of the notification history.
  const direct = await page.context().newPage();
  const details = direct.locator('.trk-lesson-summary');
  const visibleProfile = details.getByRole('link', {
    name: 'Анкета',
    exact: true,
  });
  if (!api) await login(direct, 'student');
  let offline = true;
  let rejected = 0;
  if (api) await direct.route(api + '/me/tutors', async route => {
    if (!offline) return route.continue();
    rejected++;
    return route.abort('failed');
  });
  await direct.goto('/me/lessons/l-1');
  if (api) {
    await expect(
      details.getByText('Не удалось загрузить ссылки на анкету и чат.'),
    ).toBeVisible();
    await expect(details.getByText('Анкета сейчас недоступна')).toHaveCount(0);
    const retry = details.getByRole('button', { name: 'Повторить' });
    const first = rejected;
    await retry.press('Enter');
    await expect.poll(() => rejected).toBeGreaterThan(first);
    await expect(retry).toBeFocused();
    await expect(visibleProfile).toHaveCount(0);
    offline = false;
    await retry.press('Enter');
    await expect(visibleProfile).toBeFocused();
  }
  await expect(visibleProfile).toHaveAttribute(
    'href',
    '/teachers/ekaterina-morozova/',
  );
  await expect(
    details.getByRole('link', { name: 'Открыть переписку' }),
  ).toHaveAttribute('href', '/me/chats/c-1');
  await expect(
    direct
      .locator('.trk-pagehead')
      .getByRole('link', { name: 'Мои уроки', exact: true }),
  ).toHaveAttribute('href', '/me/lessons');
  await expectNoHorizontalScroll(direct);
  expect(newConversationsOrMessages).toEqual([]);
});
