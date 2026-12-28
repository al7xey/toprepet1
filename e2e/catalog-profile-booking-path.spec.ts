import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectProfileScheduleOpen } from './helpers';

test('Каталог → анкета: цена, запись на выбранное время и свободный переход в чат', async ({ page, viewport, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  const mobile = (viewport?.width ?? 0) < 600;
  if (!mobile) await page.setViewportSize({ width: 1024, height: 900 });
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2026-12-21T17:00:00Z'));

  await page.goto('/teachers/');
  const card = page.getByRole('region', { name: 'Преподаватели', exact: true })
    .locator('a[data-tutor-id="ekaterina-morozova"]');
  await card.click();
  const main = page.getByRole('main');
  const write = main.getByRole('button', { name: 'Написать', exact: true });
  const jump = main.getByRole('button', { name: 'Скрыть расписание', exact: true });
  const rate = main.locator('.profile-fee');
  const calendar = main.getByRole('region', { name: 'Расписание занятий', exact: true });
  const section = main.getByRole('heading', { name: 'Образование и достижения', exact: true });
  const profile = main.locator('.trh-pf-main');
  const schedule = main.locator('.trh-pf-scheduling');
  const slot = calendar.locator('button.slot:enabled').first();
  const booking = main.getByRole('link', { name: 'Записаться на урок', exact: true });
  const actualPrice = main.locator('.trh-pf-booking .trk-price-xl');
  const title = main.getByRole('heading', { name: 'Екатерина Морозова', exact: true, level: 1 });
  await expect(title).toBeVisible({ timeout: 15_000 });
  const profileSubjects = main.locator('.trh-pf-subjects');
  await expect(profileSubjects).toHaveText('Английский язык');
  await expect(profileSubjects).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(profileSubjects).toHaveCSS('border-top-width', '0px');
  await expect(profileSubjects).toHaveCSS('font-weight', '650');
  await expect(profileSubjects).toHaveCSS('color', await title.evaluate(el => getComputedStyle(el).color));
  await expect(write).toHaveClass(/btn-primary/);
  await expect(jump).toHaveClass(/btn-line/);
  await expect(write).toBeVisible();
  await expect(schedule.getByRole('button',{name:'Написать',exact:true})).toBeInViewport({ratio:1});
  await expect(jump).toBeVisible();
  const proof = process.env.TOPREPET_PUBLIC_FLOW_PROOF;
  if (proof) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: `${proof}/${info.project.name}-entry.png`, animations: 'disabled'});
  }
  const position = await Promise.all([profile, schedule, section].map(locator => locator.evaluate(el => {
    const { width, top } = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return { top, width: width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
  })));
  const rateStart = await rate.count();
  if (rateStart) {
    await expect(rate).toBeInViewport({ ratio: 1 });
    await expect(rate.locator('b')).toHaveText(/1\s*200\s*₽/);
    for (const rateBlock of [rate]) {
      await expect(rateBlock.locator('span')).toHaveText('за 60 минут');
      const separate = await rateBlock.evaluate(el => {
        const amount = el.querySelector('b')!;
        const duration = el.querySelector('span')!;
        return duration.getBoundingClientRect().top - amount.getBoundingClientRect().bottom >= 4
          && parseFloat(getComputedStyle(amount).fontSize) > parseFloat(getComputedStyle(duration).fontSize);
      });
      expect(separate, 'Сумма заметнее длительности и расположена отдельно').toBe(true);
    }
  }

  await expectProfileScheduleOpen(page);
  if (mobile) await jump.tap(); else await jump.press('Enter');
  const reopen = main.getByRole('button', { name: 'Расписание', exact: true });
  await expect(reopen).toHaveAttribute('aria-expanded', 'false');
  await expect(calendar).toBeHidden();
  if (mobile) await reopen.tap(); else await reopen.press('Enter');
  await expect(main.getByRole('button',{name:'Скрыть расписание'})).toHaveAttribute('aria-expanded','true');
  await expect(calendar).toBeVisible();
  await expect(actualPrice).toHaveText((await rate.locator('b').innerText()).trim());
  await expect(slot).toBeVisible({ timeout: 15_000 });
  const chosen = (await slot.innerText()).trim();
  if (mobile) await slot.tap(); else await slot.press('Enter');
  await expect(main.locator('.trh-pf-chosen')).toContainText(chosen);
  const href = (await booking.getAttribute('href'))!;
  expect(new URL(href, origin).searchParams.get('start')).toBeTruthy();
  await expectNoHorizontalScroll(page);
  if (proof) {
    await booking.scrollIntoViewIfNeeded();
    await page.screenshot({path: `${proof}/${info.project.name}-chosen.png`, animations: 'disabled'});
    console.log(JSON.stringify({ project: info.project.name, rateVisible: Boolean(rateStart), position, price: await actualPrice.innerText() }));
  }

  expect(rateStart, 'Цена рядом с действиями на первом экране').toBe(1);
  expect(position[1].top, 'Начать выбор времени можно до длинных разделов').toBeLessThan(position[2].top);
  if (!mobile) {
    expect(position[1].width,'На десктопе панель не уже полноценного календаря').toBeGreaterThanOrEqual(300);
    const form=await booking.boundingBox();expect(form!.width,'Кнопка занимает ширину формы, а не страницы').toBeGreaterThan(position[1].width*.80);
    expect(form!.width).toBeLessThan(position[0].width*.65);
  }

  await booking.click();
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === href);
  await page.goBack();
  await write.click();
  await expect(page).toHaveURL(url=>url.pathname==='/me/chats/new'&&url.searchParams.get('tutor')==='ekaterina-morozova');
  await expect(page.getByLabel('Ваше сообщение')).toHaveValue('');
  await page.getByLabel('Ваше сообщение').fill('Здравствуйте!');
  await page.getByRole('button',{name:'Войти и продолжить'}).click();
  await expect(page).toHaveURL(url=>url.pathname==='/login'&&new URL(url.searchParams.get('next')!,url).searchParams.get('tutor')==='ekaterina-morozova');
});
