import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

// Layout viewport of a 1280×900 desktop at 400%. Not a device emulation.
test.use({ viewport: { width: 320, height: 225 }, hasTouch: false, isMobile: false });

const profile = '/teachers/ekaterina-morozova/';

async function focusIsReachable(control: Locator) {
  await expect(control).toBeFocused();
  await expect.poll(() => control.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  }), { message: 'Видимый фокус не перекрыт шапкой или панелью действий' }).toBe(true);
}

async function skipNavigation(page: Page) {
  const before = page.url();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'К содержимому', exact: true });
  await focusIsReachable(skip);
  await page.keyboard.press('Enter');
  await expect(page.locator('main#main')).toBeFocused();
  await page.keyboard.press('Tab');
  if (process.env.AUDIT_STAGE && before.includes('/teachers/ekaterina')) await page.screenshot({path:'work/audit/'+process.env.AUDIT_STAGE+'-focus.png'});
  await focusIsReachable(page.locator('main :focus'));
  await expect(page).toHaveURL(before);
  await expectNoHorizontalScroll(page);
}

test('TRD-441/445: пропустить навигацию и вернуться к управлению анкетой', async ({ page }) => {
  for (const route of ['/', '/teachers/?sort=price_desc', profile]) {
    await page.goto(route, { waitUntil: 'networkidle' });
    await skipNavigation(page);
  }
  await page.locator('.trk-contact-action').focus();
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await page.keyboard.press('Shift+Tab');
  await focusIsReachable(page.locator('.trh-pf-review-jump'));
  await page.keyboard.press('Shift+Tab');
  await focusIsReachable(page.locator('.trh-pf-photo .trh-pf-share'));
  await page.keyboard.press('Shift+Tab');
  await focusIsReachable(page.locator('.trh-pf-photo .trh-pf-back'));
});

test('TRD-445/459: фокус действий сообщения не уходит под ввод при узком окне', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1', { waitUntil: 'networkidle' });
  await skipNavigation(page);
  const actions = page.locator('.tg-msg-more');
  const count = await actions.count();
  expect(count).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).focus();
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    await focusIsReachable(actions.nth(i));
  }
  for (let i = count - 2; i >= 0; i--) {
    await page.keyboard.press('Shift+Tab');
    await focusIsReachable(actions.nth(i));
  }
});

test('TRD-458: удвоение текста не обрезает шаги, имя или специализацию', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const [url, selector] of [
    ['/', '.p-home-paths .btn, .p-home-learn, #how h3, #how p, .trh-recruit > .btn'],
    ['/teachers/', '.tutor-card--sketch .trh-tutor-name, .tutor-card--sketch .tutor-card-description'],
    [profile, '#tutor-name, .trk-contact-action, .trh-pf-jump'],
  ]) {
    await page.goto(url, { waitUntil: 'networkidle' });
    const labels = page.locator(selector);
    await expect(labels.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // Double actual pixel sizes, including controls which do not inherit rem.
    await labels.evaluateAll(nodes => {
      const sizes = nodes.map(el => parseFloat(getComputedStyle(el).fontSize));
      nodes.forEach((el, i) => (el as HTMLElement).style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
    });
    if (process.env.AUDIT_STAGE && url === '/') await labels.last().screenshot({path:'work/audit/'+process.env.AUDIT_STAGE+'-text.png'});
    const clipped = await labels.evaluateAll(nodes => nodes.filter(el => {
      const css = getComputedStyle(el);
      return el.scrollWidth > el.clientWidth + 1 ||
        (css.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1);
    }).map(el => el.textContent));
    expect(clipped, url).toEqual([]);
    await expectNoHorizontalScroll(page);
  }
});
