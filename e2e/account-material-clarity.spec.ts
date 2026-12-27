import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

// Only synthetic demo fixtures. A card's content should remain reachable after
// changing its material, not just match a CSS property in a static snapshot.
test.beforeEach(({ baseURL }) => test.skip(!baseURL || new URL(baseURL).hostname !== '127.0.0.1' || !!process.env.E2E_API_URL, 'Локальная демо-сборка'));

test('Входящие и исходящие различимы; даты не сливаются со служебным текстом', async ({page}) => {
  await login(page,'student');
  await page.goto('/me/chats');
  const list = page.getByRole('navigation',{name:'Список переписок'});
  await list.getByRole('link').first().click();
  const log = page.getByRole('log');
  const outgoing = log.locator('.tg-msg.out').first();
  const incoming = log.locator('.tg-msg.in').first();
  await expect(outgoing).toBeVisible();
  await expect(incoming).toBeVisible();
  const material = await outgoing.evaluate(e=>getComputedStyle(e).backgroundImage);
  expect(material).toContain('gradient');
  await expect(incoming).not.toHaveCSS('background-image',material);
  await expect.poll(()=>log.locator('.tg-day').first().evaluate(e=>parseFloat(getComputedStyle(e,'::before').height))).toBeGreaterThan(.8);
  await expectNoHorizontalScroll(page);
});

test('Запись отделена от рабочих часов, выбор времени остаётся нативным', async ({page}) => {
  await login(page,'tutor');
  await page.goto('/tutor/schedule');
  const lesson = page.locator('.ms-book-card a.trk-tt-item').first();
  await expect(lesson).toBeVisible();
  await expect(lesson).toHaveCSS('box-shadow',/inset/);
  const href=await lesson.getAttribute('href');
  await lesson.click();
  await expect(page).toHaveURL(url=>url.pathname===href);
  await expect(page.getByRole('main').getByRole('heading', { name: /Английский|Математика|Информатика/i }).first()).toBeVisible();
  await page.goto('/tutor/schedule?view=week');
  const pick=page.locator('.msw-week .trk-hour select').first();
  await expect(pick).toBeVisible();
  await expect(pick).toHaveCSS('appearance','none');
  await expect(pick).toHaveCSS('box-shadow',/inset/);
  await pick.focus();
  await expect(pick).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('Ответ автора, сводка и карточка урока не теряются в фоне', async ({page}) => {
  await login(page,'tutor');
  await page.goto('/tutor/reviews');
  await expect.poll(()=>page.locator('.wr-review .trk-reply').first().evaluate(e=>parseFloat(getComputedStyle(e).borderInlineStartWidth))).toBeGreaterThan(1.5);
  await page.goto('/tutor/lessons');
  const lesson=page.locator('.ll-fit .trk-lesson').first();
  await expect(lesson).toHaveCSS('box-shadow',/inset/);
});

test('Сводка истории отделена от списка событий', async ({page}) => {
  await login(page,'student');
  await page.goto('/me/history');
  const summary=page.locator('.lh-summary .wr-metrics');
  await expect(summary).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(summary).toHaveCSS('background-image','none');
  await expect(summary).toHaveCSS('backdrop-filter','none');
  await expect(summary).toHaveCSS('box-shadow',/inset/);
  await expectNoHorizontalScroll(page);
});

test('Подсказки о данных открываются нативно, а значения уроков стоят на одной линии', async ({page}) => {
  await login(page,'student');
  await page.goto('/me/account/settings?section=privacy');
  const more=page.locator('summary').filter({hasText:'Что входит в файл'});
  await expect(more).toBeVisible();
  expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await more.focus(); await page.keyboard.press('Enter');
  await expect(page.getByText('В JSON также входят', {exact:false})).toBeVisible();
  await page.goto('/me/tutors');
  const facts=page.locator('.mr-member-card .mr-facts').first();
  await expect(facts).toBeVisible();
  const tops=await facts.locator('dd').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
  expect(tops).toHaveLength(2); expect(Math.abs(tops[0]-tops[1])).toBeLessThan(1.5);
});

test('Заголовок шага не выглядит кнопкой и сохраняет программный фокус', async ({page}) => {
  await login(page,'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const h3 = page.getByRole('heading', {name:'Сколько стоят занятия',exact:true});
  await expect(h3).toBeFocused();
  await expect(h3).toHaveCSS('outline-style','none');
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  const h2 = page.getByRole('heading',{name:'Что и как вы преподаёте',exact:true});
  await expect(h2).toBeFocused();
  await expect(h2).toHaveCSS('outline-style','none');
  await page.keyboard.press('Tab');
  await expect.poll(()=>page.evaluate(()=> document.activeElement?.matches(':focus-visible'))).toBe(true);
});

test('Пустые звезды различимы и выбор оценки сохраняет радиогруппу',async ({page})=>{
  await login(page,'student');
  await page.goto('/me/lessons/l-5/review');
  const stars=page.locator('.p-lesson-review .trk-rating-star');
  await expect(stars).toHaveCount(5);
  const a=await stars.first().evaluate(e=>getComputedStyle(e).color);
  expect(a).not.toBe('rgb(189, 197, 211)');
  await page.getByRole('radio',{name:'3 из 5, нормально'}).check();
  await expect(page.getByRole('radio',{name:'3 из 5, нормально'})).toBeChecked();
  await expect(page.getByText('Нормально',{exact:true})).toBeVisible();
  expect(await stars.locator('.i').count()).toBe(5);
  await expectNoHorizontalScroll(page);
});
