import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const capture = process.env.TOPREPET_RESPONSE_THEME_CAPTURE;

function paint(button: Locator) {
  return button.evaluate((element) => {
    const s = getComputedStyle(element);
    return {
      bg: s.backgroundColor, image: s.backgroundImage, color: s.color, edge: s.boxShadow,
      outline: s.outlineStyle, outlineWidth: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset),
      border: parseFloat(s.borderTopWidth), focus: element.matches(':focus-visible, [data-roving-focus]:focus'),
      nativeFocus: element.matches(':focus-visible'), rovingFocus: element.matches('[data-roving-focus]:focus'),
    };
  });
}

test('отклик репетитора: выбранные день и время используют один прозрачный контур', async ({ page, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Локальные демоданные; отклик не отправляется');
  const origin = new URL(baseURL!).origin;
  await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  await page.goto('/tutor/requests');
  const activate = (button: Locator) => info.project.name.startsWith('phone') ? button.tap() : button.click();
  await activate(page.getByRole('button', { name: 'Откликнуться', exact: true }).first());
  const modal = page.getByRole('dialog', { name: 'Отклик на заявку' });
  const tabs = modal.getByRole('tablist', { name: 'День' });
  const times = modal.getByRole('tabpanel');
  const chips = modal.getByRole('list', { name: 'Выбранное время' });
  const captureState = async (label: string) => {
    if (!capture) return;
    await modal.locator('.p-tutor-response-calendar').evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({ path: `${capture}-${info.project.name}-${label}.png` });
  };
  const chosenDate = tabs.getByRole('tab').nth(1);
  await activate(chosenDate);
  await expect(chosenDate).toHaveAttribute('aria-selected', 'true');
  const timeChoice = times.getByRole('button').first();
  await activate(timeChoice);
  await expect(timeChoice).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('listitem')).toHaveCount(1);
  await captureState('pointer');
  const selected = [await paint(chosenDate), await paint(timeChoice)];
  const dateLens = tabs.locator('.trk-choice-optic');
  const timeLens = times.locator('.trk-choice-optic');
  await expect.poll(async () => {
    const boxes = await Promise.all([chosenDate.boundingBox(), timeChoice.boundingBox(), dateLens.boundingBox(), timeLens.boundingBox()]);
    if (boxes.some((box) => !box)) return Infinity;
    const [day, time, dayGlass, timeGlass] = boxes.map((box) => box!);
    return Math.max(Math.abs(day.x - dayGlass.x), Math.abs(time.x - timeGlass.x), Math.abs(day.width - dayGlass.width), Math.abs(time.width - timeGlass.width));
  }).toBeLessThan(2);

  await chosenDate.press('ArrowRight');
  const nextDate = tabs.getByRole('tab').nth(2);
  await expect(nextDate).toBeFocused();
  await expect(nextDate).toHaveAttribute('aria-selected', 'true');
  await captureState('keyboard-day');
  const focusedDay = await paint(nextDate);
  const nextTime = times.getByRole('button').first();
  await page.keyboard.press('Tab');
  await expect(nextTime).toBeFocused();
  await expect(nextDate).not.toHaveAttribute('data-roving-focus');
  await page.keyboard.press('Space');
  await expect(nextTime).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('listitem')).toHaveCount(2);
  await captureState('keyboard-time');
  const focusedTime = await paint(nextTime);

  await page.emulateMedia({ forcedColors: 'active' });
  await expect(timeLens).toBeHidden();
  await captureState('forced-colors');
  const forced = [await paint(nextDate), await paint(nextTime)];
  await page.keyboard.press('Space');
  await expect(chips.getByRole('listitem')).toHaveCount(1);
  await expect(nextTime).toHaveAttribute('aria-pressed', 'false');

  await nextDate.press('Home');
  const firstDate = tabs.getByRole('tab').first();
  await expect(firstDate).toBeFocused();
  await expect(firstDate).toHaveAttribute('aria-selected', 'true');
  await captureState('forced-keyboard-day');
  const forcedDay = await paint(firstDate);
  await page.emulateMedia({ forcedColors: 'none' });
  await activate(chosenDate);
  await expect(chosenDate).toHaveAttribute('aria-selected', 'true');
  await expect(firstDate).not.toHaveAttribute('data-roving-focus');
  await expect(chosenDate).not.toHaveAttribute('data-roving-focus');
  await captureState('pointer-after-keyboard');
  const pointerReturn = await paint(chosenDate);
  await modal.getByRole('button', { name: 'Закрыть', exact: true }).press('Enter');
  await page.getByRole('dialog',{name:'Закрыть отклик?'}).getByRole('button',{name:'Закрыть без сохранения',exact:true}).click();
  await expect(modal).toBeHidden();
  await expectNoHorizontalScroll(page);

  // Compare exact paint once all steps, including cancellation, were exercised.
  for (const style of [...selected, pointerReturn]) {
    expect(style).toMatchObject({ bg: 'rgba(0, 0, 0, 0)', outline: 'none', border: 0 });
    // The chosen cell carries the same neutral translucent material as other
    // selections, beneath the separate moving optic. Reject a blue/opaque fill.
    expect(style.image).toMatch(/^linear-gradient\(/);
    const stops = [...style.image.matchAll(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/g)];
    expect(stops.length).toBeGreaterThanOrEqual(2);
    for (const [,r,g,b,a] of stops) {
      expect(Math.max(+r,+g,+b)-Math.min(+r,+g,+b)).toBeLessThanOrEqual(4);
      expect(+a).toBeGreaterThan(0);
      expect(+a).toBeLessThan(1);
    }
    expect(style.color).not.toBe('rgb(255, 255, 255)');
    expect((style.edge.match(/inset/g) ?? []).length).toBe(1);
    expect(style.edge).toBe('rgb(48, 49, 57) 0px 0px 0px 2px inset');
  }
  for (const style of [focusedDay, focusedTime, ...forced, forcedDay]) {
    expect(style).toMatchObject({ outline: 'solid', edge: 'none', border: 0 });
    expect(style.outlineWidth).toBeGreaterThanOrEqual(1.7);
    expect(style.offset).toBeLessThanOrEqual(-1.7);
  }
  expect(focusedDay.rovingFocus && forcedDay.rovingFocus).toBe(true);
  expect(focusedTime.nativeFocus && forced[1].nativeFocus).toBe(true);
  expect(forced[0].focus).toBe(false);
});
