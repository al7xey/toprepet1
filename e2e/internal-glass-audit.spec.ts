import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('анкету в каталоге видно при переходе клавиатурой', async ({ page }) => {
  await page.goto('/teachers');
  const card = page.locator('a.tutor-card--sketch').first();
  await expect(card).toBeVisible();
  await page.keyboard.press('Tab');
  await card.focus();
  await expect(card).toHaveCSS('outline-style', 'solid');
  await expect(card).toHaveCSS('outline-width', '2px');
});

test('выбор даты связан со временем, а фокус не маскирует выбранное состояние', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/teachers/ekaterina-morozova/');
  const dates = page.getByRole('tablist', { name: 'День' });
  const first = dates.getByRole('tab').first();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(dates.locator('.trk-choice-optic')).toBeVisible();
  const dayPanel = page.getByRole('tabpanel', { name: (await first.getAttribute('aria-label'))! });
  await expect(dayPanel).toBeVisible();
  expect(await first.getAttribute('aria-controls')).toBe(await dayPanel.getAttribute('id'));
  await first.focus();
  await first.press('ArrowRight');
  const next = dates.getByRole('tab').nth(1);
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('aria-selected', 'true');
  await expect(next).toHaveCSS('outline-style', 'solid');
  await expect(next).toHaveCSS('outline-offset', '1px');
  await expect(next).toHaveCSS('box-shadow', /98, 108, 136/);
  const time = page.getByRole('tabpanel', { name: (await next.getAttribute('aria-label'))! }).locator('.slot').first();
  await time.click();
  await expect(time).toHaveAttribute('aria-pressed', 'true');
  await expectNoHorizontalScroll(page);
});

test('favicon starts with the graphite brand before the app loads', async ({ request }) => {
  const icon = await request.get('/favicon.svg');
  expect(icon.ok()).toBe(true);
  expect(await icon.text()).toContain('fill="#303139"');
});

test('ИИ-помощник отделён от переписок: новый разговор и история доступны с экрана', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  await expect(page.getByRole('heading', { name: 'ИИ-помощник' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Диалоги' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Начать новый разговор' })).toHaveCount(0);
  const question = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect(question).toBeVisible();
  await question.fill('а'.repeat(1499) + '🚀');
  await expect(page.getByRole('button', { name: 'Отправить', exact: true })).toBeEnabled();
  await question.fill('а'.repeat(1500) + '🚀');
  await expect(page.getByRole('button', { name: 'Отправить', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  await expect(page.getByRole('complementary', { name: 'История ИИ-помощника' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'История разговоров с ИИ-помощником' })).toBeFocused();
  await expectNoHorizontalScroll(page);
});

const portraitProfile = '/teachers/ekaterina-morozova/';
const portraitRendition = /\/images\/teachers\/ekaterina-morozova-480\.webp$/;

async function openWithFailedPrerenderedPortrait(page: Page) {
  let releaseScripts!: () => void;
  const scriptGate = new Promise<void>((resolve) => { releaseScripts = resolve; });
  await page.route('**/assets/*.js', async (route) => {
    await scriptGate;
    await route.continue();
  });
  const portrait = page.locator('.trh-pf-photo');
  try {
    await page.goto(portraitProfile, { waitUntil: 'commit' });
    // Make the prerendered resource fail before React can attach onError,
    // regardless of browser scheduling or machine speed.
    await expect.poll(() => portrait.locator('img').evaluate((node) => {
      const image = node as HTMLImageElement;
      return image.complete && image.naturalWidth === 0;
    })).toBe(true);
  } finally {
    releaseScripts();
  }
  return portrait;
}

test('анкета сохраняет расписание, если портрет не загрузился', async ({ page }) => {
  await page.route('**/*', (route) => route.request().resourceType() === 'image' ? route.abort() : route.continue());
  const portrait = await openWithFailedPrerenderedPortrait(page);
  await expect(page.getByRole('heading', { name: 'Екатерина Морозова' })).toBeVisible();
  await expect(portrait.locator('img')).toHaveCount(0);
  await expect(portrait.locator(':scope > svg.i')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Расписание занятий' })).toBeVisible();
});

test('после ошибки адаптивной копии анкета загружает исходный портрет', async ({ page }) => {
  await page.route(portraitRendition, (route) => route.abort());
  const portrait = await openWithFailedPrerenderedPortrait(page);
  const original = portrait.getByRole('img', { name: 'Фото: Екатерина Морозова' });
  await expect(original).not.toHaveAttribute('srcset');
  await expect.poll(() => original.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(portrait.locator(':scope > svg.i')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Расписание занятий' })).toBeVisible();
});
