import { expect, test } from '@playwright/test';
import { openProfileSchedule, login } from './helpers';

test('урок и знакомство сохраняют выбранный предмет и используют отдельные слоты', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  await expect(page.locator('a.tc[href$="/ekaterina-morozova/"] .rt')).toHaveText('5,0');
  await page.locator('a.tc[href$="/ekaterina-morozova/"]').click();
  // Закрепление портрета зависит от ширины, а не от сенсорного ввода на планшете.
  if (await page.evaluate(() => matchMedia('(max-width: 760px)').matches)) {
    const sheet = page.locator('.trh-pf-sheet');
    const portrait = page.locator('.trh-pf-photo');
    await expect(sheet).toBeVisible();
    await expect(portrait).toHaveCSS('position','sticky');
    // The image sticks only while the sheet begins to overlap it; later it must
    // leave the viewport so it cannot cover lesson details or reviews.
    await portrait.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top+24));
    await expect.poll(async () => Math.abs((await portrait.boundingBox())!.y)).toBeLessThanOrEqual(1);
    await sheet.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top + 8));
    await expect.poll(async () => (await sheet.boundingBox())!.y).toBeLessThanOrEqual(0);
    await expect.poll(async () => (await portrait.boundingBox())!.y).toBeLessThan(-100);
  } else {
    await expect(page.locator('.trh-pf-photo')).toHaveCSS('position', 'relative');
  }
  await openProfileSchedule(page);
  const booking = page.locator('.trh-pf-booking');
  // Один неизменяемый предмет виден в шапке и не дублируется под слотами.
  await expect(page.locator('.trh-pf-subjects')).toHaveText('Английский язык');
  const fixedSubject = booking.getByText('Английский язык', { exact: true });
  await expect(fixedSubject).toBeHidden();
  const rate=page.getByRole('complementary',{name:'Связь с преподавателем'}).locator('.profile-fee');
  await expect(rate).toBeVisible();
  await expect(rate).toContainText(/1\s?200\s?₽/);
  await expect(rate).toContainText(/60\sминут/);
  await expect(booking.getByRole('link', { name: /Бесплатное знакомство/ })).toBeVisible();
  expect(new URL(await booking.getByRole('link', { name: /Бесплатное знакомство/ }).getAttribute('href') ?? '', page.url()).searchParams.get('start')).toBeNull();

  const schedule = page.locator('.trh-pf-calendar');
  const slot = schedule.locator('.slot:not([disabled])').first();
  const day = await schedule.getByRole('tab', { selected: true }).getAttribute('aria-label');
  const time = (await slot.innerText()).trim();
  await slot.click();
  await expect(booking.locator('.trh-pf-chosen')).toContainText(time);
  await booking.getByRole('link', { name: 'Записаться на урок', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Запись на урок' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('subject')).toBe('Английский язык');
  await expect(page.locator('.trk-summary')).toContainText(`${day}, ${time}`);
  const selected = page.getByRole('region', { name: 'Когда' }).locator('.slot[aria-pressed=true]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveText(time);

  await page.getByRole('link', { name: 'К анкете' }).click();
  if(await page.getByRole('button',{name:'Расписание',exact:true}).isVisible())await openProfileSchedule(page);
  await booking.getByRole('link', { name: /Бесплатное знакомство/ }).click();
  const introHeading = page.getByRole('heading', { name: 'Запись на знакомство' });
  await expect(introHeading).toBeVisible();
  // Wait for the form, not the matching heading on its loading view.
  await expect(page.locator('.trk-summary .trk-total')).toContainText('Бесплатно');
  const compact = await page.evaluate(() => matchMedia('(max-width: 960px)').matches);
  // The documented desktop scale is 28 px with a 44 px action; compact layouts keep the previous rhythm.
  expect(await introHeading.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(compact ? 26 : 28);
  const submit = page.getByRole('button', { name: 'Записаться на знакомство', exact: true });
  expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(compact ? 48 : 44);
  expect(new URL(page.url()).searchParams.get('kind')).toBe('intro');
  await expect(page.locator('.slot:not([disabled])').first()).toBeVisible();
  // Both entry types preserve the chosen start only when their own calendar offers it.
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveText(time);
  const stale=new URL(page.url());
  const original=stale.searchParams.get('start');
  expect(original).toBeTruthy();
  stale.searchParams.set('start',new Date(Date.parse(original!)+37_000).toISOString());
  await page.goto(stale.pathname+stale.search);
  await expect(page.getByText('Это время больше недоступно. Выберите другое.',{exact:true})).toBeVisible();
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveCount(0);
  await expect(page.getByText('Способ оплаты', { exact: true })).toHaveCount(0);
});

test('правила можно открыть до записи без потери данных, карта не загружается', async ({ page }) => {
  const cardRequests: string[] = [];
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/me/cards') cardRequests.push(request.url()); });
  await login(page, 'student');
  await page.goto('/book/ekaterina-morozova?kind=regular&subject=Английский+язык');
  const slot = page.locator('.slot:not([disabled])').first();
  await slot.click();
  const when = page.getByText('Время не выбрано', { exact: true });
  await expect(when).toHaveCount(0);
  const rules = page.locator('.p-student-book-rules > summary');
  await expect(rules).toHaveAccessibleName('Показать правила');
  await expect(rules.locator('svg')).toHaveCount(0);
  const summary = page.getByText('До согласия второй стороны время урока не меняется.', { exact: true });
  const steps = page.locator('.p-book-review .trk-summary');
  const consent = page.getByRole('checkbox', { name: /Согласен\(на\) с правилами/ });
  if (process.env.TOPREPET_BOOK_RULE_PROOF) await steps.screenshot({ path: process.env.TOPREPET_BOOK_RULE_PROOF + '-' + test.info().project.name + '-closed.png' });
  await expect(summary).toBeVisible();
  await expect(consent).toHaveAccessibleDescription('До согласия второй стороны время урока не меняется.');
  await rules.focus();
  await page.keyboard.press('Enter');
  const full = page.getByText(/Откройте запись в разделе «Занятия»/);
  await expect(full).toBeVisible();
  await expect(rules).toHaveAccessibleName('Скрыть правила');
  await expect(when).toHaveCount(0);
  await expect(consent).not.toBeChecked();
  await page.keyboard.press('Tab');
  await expect(consent).toBeFocused();
  await page.keyboard.press('Space');
  await rules.focus();
  await page.keyboard.press('Enter');
  await expect(full).not.toBeVisible();
  await expect(rules).toHaveAccessibleName('Показать правила');
  await expect(summary).toBeVisible();
  await expect(consent).toBeChecked();
  if (process.env.TOPREPET_BOOK_RULE_PROOF) await steps.screenshot({ path: process.env.TOPREPET_BOOK_RULE_PROOF + '-' + test.info().project.name + '-accepted.png' });
  await page.getByRole('button', { name: 'Записаться', exact: true }).click();
  await expect(page).toHaveURL(/\/done/);
  await page.getByRole('link', { name: 'Открыть запись' }).click();
  await expect(page.getByText('Напрямую репетитору', { exact: true })).toBeVisible();
  await expect(page.getByText('Бесплатно', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Отменить урок' }).click();
  await expect(page.getByRole('dialog')).toContainText('обсудите отмену с репетитором напрямую');
  await expect(page.getByRole('dialog')).not.toContainText(/разморож|вернутся|получит/i);
  expect(cardRequests).toEqual([]);
});

test('бесплатное знакомство не показывает способ оплаты и не просит возврат при отмене', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/book/mikhail-orlov?kind=intro');
  await expect(page.getByRole('heading', { name: 'Запись на знакомство' })).toBeVisible();
  await page.locator('.slot:not([disabled])').first().click();
  await page.getByText('Согласен(на) с правилами').click();
  await page.getByRole('button', { name: 'Записаться на знакомство', exact: true }).click();
  await expect(page).toHaveURL(/\/done/);
  await page.getByRole('link', { name: 'Открыть запись' }).click();
  await expect(page.getByText('Бесплатно', { exact: true })).toBeVisible();
  await expect(page.getByText('Оплата', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Отменить урок' }).click();
  await expect(page.getByRole('dialog')).not.toContainText(/оплат|вернутся|получит/i);
});
