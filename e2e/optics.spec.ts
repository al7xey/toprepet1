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

test('предметы в одну строку, крайние варианты доступны с клавиатуры без стрелок', async ({page}) => {
  await page.goto('/learn');
  const bar = page.getByRole('toolbar', { name: 'Фильтры по предметам' });
  await expect(bar.getByRole('button', {name:'Математика'})).toBeVisible();
  expect(await bar.evaluate(el => new Set(Array.from(el.children).filter(e=>e.tagName==='BUTTON').map(e=>Math.round(e.getBoundingClientRect().y+e.getBoundingClientRect().height/2))).size)).toBe(1);
  await expect(page.getByRole('button',{name:/^(Следующие|Предыдущие) предметы$/})).toHaveCount(0);
  const choices = bar.getByRole('button');
  if (await bar.evaluate(el=>el.scrollWidth>el.clientWidth)) {
    await choices.first().focus();
    const n = await choices.count();
    for (let i=1;i<n;i++) await page.keyboard.press('Tab');
    await expect(choices.last()).toBeFocused();
    await expect(choices.last()).toBeInViewport({ratio:0.95});
    await expect.poll(()=>bar.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
    for (let i=1;i<n;i++) await page.keyboard.press('Shift+Tab');
    await expect(choices.first()).toBeFocused();
    await expect.poll(()=>bar.evaluate(el=>el.scrollLeft)).toBe(0);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
});
