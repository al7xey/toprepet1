import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.skip(Boolean(process.env.E2E_API_URL), 'Uses disposable demo accounts and image fixture');
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('first profile step displays portrait and fields together on desktop, saves preview without loss', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile');
  await page.getByRole('link', { name: 'Редактировать анкету' }).click();
  const name = page.getByLabel('Имя', { exact: true });
  await expect(name).toBeVisible();
  const photo = page.locator('.trk-photo-big');
  const geometry = () => page.locator('.p-tutor-wizard').evaluate(node => {
    const photo = node.querySelector('.trk-photo-big')!.getBoundingClientRect();
    const name = node.querySelector('input[autocomplete=given-name]')!.getBoundingClientRect();
    return { desktop: innerWidth >= 961, nextToPhoto: name.left > photo.right, nearTop: name.top - photo.top < 120, belowPhoto: name.top >= photo.bottom - 1, photoHeight: photo.height };
  });
  const check = async () => {
    const g = await geometry();
    if (g.desktop) {
      expect(g.nextToPhoto).toBe(true);
      expect(g.nearTop).toBe(true);
      expect(g.photoHeight).toBeLessThan(420);
    } else expect(g.belowPhoto).toBe(true);
    await expectNoHorizontalScroll(page);
  };
  const size = page.viewportSize()!;
  if (size.width >= 961) {
    await page.setViewportSize({ width: 1024, height: 768 });
    await check();
    await page.setViewportSize(size);
  }
  await check();

  const long = 'Александра-Екатерина Константинопольская Александровна';
  const headline = 'Готовлю к разговорному английскому и международным экзаменам';
  const about = 'На занятиях разбираем вопросы грамматики, читаем тексты и регулярно практикуем разговорную речь.';
  await name.fill(long);
  await page.getByLabel('Коротко о вас', { exact: true }).fill(headline);
  await page.getByLabel('О себе', { exact: true }).fill(about);
  // Generate a harmless synthetic wide image in this browser, independent of project assets.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 400;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#b5d3ee';
    ctx.fillRect(0, 0, 1200, 400);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles({ name: 'wide-fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(photo.locator('img')).toHaveAttribute('src', /^data:image\//);
  await expect.poll(() => photo.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await check();
  const savedImage = await photo.locator('img').getAttribute('src');
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Что и как вы преподаёте' })).toBeVisible();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(name).toHaveValue(long);
  await page.reload();
  await expect(name).toHaveValue(long);
  await expect(page.getByLabel('Коротко о вас', { exact: true })).toHaveValue(headline);
  await expect(page.getByLabel('О себе', { exact: true })).toHaveValue(about);
  await expect(photo.locator('img')).toHaveAttribute('src', savedImage!);
  await check();
});

test('student cannot open tutor editor', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/tutor/profile/edit?step=1');
  await expect(page).not.toHaveURL(/\/tutor\/profile\/edit/);
  await expect(page.locator('.p-tutor-wizard')).toHaveCount(0);
});
