import { expect, test, type Locator } from '@playwright/test';

const material = (el: Locator) => el.evaluate(node => {
  const css = getComputedStyle(node);
  return { fill: css.backgroundImage, color: css.backgroundColor, edge: css.borderTopColor };
});

for (const width of [320, 390, 430]) {
  test(`Стрелка каталога, бургер и крестик — стекло карточек, ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    const header = page.locator('.trh-public-nav > header');
    const card = page.locator('.tc.tutor-card--sketch').first();
    const arrow = page.getByRole('link', {name:'Все анкеты',exact:true});
    const burger = header.getByRole('button', {name:'Открыть меню'});
    const close = page.getByRole('button', {name:'Закрыть меню'});
    await expect(card).toBeVisible();
    const check = async (control:Locator) => {
      await expect(control).toBeVisible();
      await expect.poll(() => material(control)).toEqual(await material(card));
      await expect(control).toHaveCSS('box-shadow','none');
      await expect(control).toHaveCSS('border-top-width','1px');
      const box = await control.boundingBox();
      expect(box!.width).toBe(44);
      expect(box!.height).toBe(44);
    };
    expect((await material(card)).fill).toMatch(/linear-gradient.*rgba/);
    await check(arrow);
    await expect(arrow.locator('svg')).toBeVisible();
    await check(burger);
    await burger.click();
    await check(close);
    await close.click();
    await arrow.evaluate(el => scrollBy({top:el.getBoundingClientRect().top-190,behavior:"instant"}));
    await expect(header).toHaveAttribute('data-scrolled','');
    await check(arrow);
    await check(burger);
    await burger.click();
    await check(close);
    await close.click();

    await page.emulateMedia({contrast:'more'});
    expect((await material(card)).fill).toBe('none');
    await check(arrow);
    await check(burger);
    await burger.click();
    await check(close);
    await close.click();

    await page.emulateMedia({contrast:'no-preference'});
    await arrow.click();
    await expect(page).toHaveURL(/\/teachers\/?$/);
  });
}

test('Круглая стрелка каталога на широком экране — материал карточки', async ({page}) => {
  for (const width of [768,1440]) {
    await page.setViewportSize({width,height:900});
    await page.goto('/');
    const arrow = page.getByRole('link', {name:'Все анкеты',exact:true});
    const card = page.locator('.tc.tutor-card--sketch').first();
    await expect(card).toBeVisible();
    await expect(arrow).toBeVisible();
    await expect(arrow.locator('svg')).toBeVisible();
    await expect.poll(() => material(arrow)).toEqual(await material(card));
    await expect(arrow).toHaveCSS('box-shadow','none');
    const box = await arrow.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeCloseTo(box!.width);
  }
});
