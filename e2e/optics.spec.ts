import { test, expect } from '@playwright/test';

test('topic lens survives nested pointer entries and tracks real rows', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/learn');
  const host = page.locator('.p-study-index').first();
  const links = host.locator('a');
  const lens = host.locator('.lg-glide-lens');
  await links.first().evaluate(link => {
    for (const target of [link, link.querySelector('span')!]) {
      target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    }
  });
  await expect(host).toHaveAttribute('data-lens-visible', '');
  await expect(host).not.toHaveAttribute('data-lens-snap', '', { timeout: 1500 });
  await links.last().focus();
  await expect.poll(async () => {
    const [a, b] = await Promise.all([links.last().boundingBox(), lens.boundingBox()]);
    return a && b ? Math.abs(a.y - b.y) + Math.abs(a.height - b.height) : 999;
  }).toBeLessThan(2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(lens).toHaveCSS('transition-duration', '0s');
});
