import { expect, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

/** Axe cannot calculate text contrast on a gradient. Check the real opaque CTA
 * foreground against the least contrasting computed background stop. */
async function expectReadableSubmit(submit: Locator) {
  const visual = await submit.evaluate((element) => {
    const css = getComputedStyle(element);
    const colors = css.backgroundImage === 'none'
      ? [css.backgroundColor]
      : (css.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []);
    const channels = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = ([r, g, b]: number[]) =>
      [r, g, b].map((v) => v / 255).map((v) =>
        v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
      ).reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0);
    const ink = channels(css.color);
    const inksOpaque = ink.length >= 3 && (ink[3] ?? 1) === 1;
    const stops = colors.map(channels);
    if (!inksOpaque || Number(css.opacity) !== 1 || !stops.length ||
      stops.some((stop) => stop.length < 3 || (stop[3] ?? 1) !== 1)) {
      return { contrast: null, color: css.color, background: css.backgroundImage + ' ' + css.backgroundColor };
    }
    const foreground = luminance(ink);
    const contrast = Math.min(...stops.map((stop) => {
      const background = luminance(stop);
      return (Math.max(foreground, background) + 0.05) /
        (Math.min(foreground, background) + 0.05);
    }));
    return { contrast, color: css.color, background: css.backgroundImage + ' ' + css.backgroundColor };
  });
  expect(visual.contrast ?? 0, 'Контраст «Найти»: ' + JSON.stringify(visual)).toBeGreaterThanOrEqual(4.5);
}

/** Identify controls by role and business intent rather than a retired hero
 * skin. All measurements are taken before Playwright scrolls/focuses a control. */
export async function inspectHomeEntry(page: Page) {
  const headingName = 'Найдите своего репетитора';
  const hero = page.getByRole('region', { name: headingName, exact: true });
  await expect(hero).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  const title = hero.getByRole('heading', { name: headingName, level: 1 });
  const form = hero.getByRole('search').locator('form');
  const input = form.getByRole('searchbox', { name: 'Предмет или имя репетитора', exact: true });
  const submit = form.getByRole('button', { name: 'Найти репетитора', exact: true });
  const actions = page.getByRole('region', { name: 'Быстрые действия', exact: true });
  const shortcuts = actions.getByRole('navigation', { name: 'Помощь с учёбой', exact: true });
  const lesson = shortcuts.getByRole('link', { name: /^Тестирование/ });
  const assistant = shortcuts.getByRole('link', { name: /^Спросить ИИ/ });
  const request = shortcuts.getByRole('link', { name: /^Создать заявку/ });
  await expect(input).toBeEditable();
  await expect(submit).toHaveAttribute('type', 'submit');
  await expect(assistant).toHaveAttribute('href', /^\/assistant\/?$/);
  await expect(lesson).toHaveAttribute('href', /^\/learn\/?$/);
  await expect(request).toHaveAttribute('href', /^\/me\/requests\/new\/?$/);
  for (const control of [title, form, input, submit, request])
    await expect(control).toBeInViewport({ ratio: 1 });
  // On the 320×568 layout the stacked lesson link starts above the fold and
  // extends below it. A click must remain reachable by ordinary scrolling.
  await expect(lesson).toBeInViewport({
    ratio: (page.viewportSize()?.width ?? 0) <= 320 ? 0.3 : 1,
  });
  for (const control of [submit, request, lesson]) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height), await control.innerText()).toBeGreaterThanOrEqual(44);
  }
  const [searchBounds, actionBounds] = await Promise.all([form.boundingBox(), shortcuts.boundingBox()]);
  expect(actionBounds!.y, 'Панель действий не перекрывает поиск')
    .toBeGreaterThanOrEqual(searchBounds!.y + searchBounds!.height);
  await expectReadableSubmit(submit);
  await expectNoHorizontalScroll(page);
  return { input, submit, lesson };
}
