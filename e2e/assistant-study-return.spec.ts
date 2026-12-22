import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const search = 'процент';
const subject = 'Математика';
const filtered = '/learn?' + new URLSearchParams({ subject, q: search });
const question = 'Подбери репетитора по химии для 9 класса, ОГЭ, бюджет до 5 тыс., будни вечером';

test('темы → ИИ → те же фильтры; анкета открывается самой карточкой', async ({ browser, page, baseURL }, info) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(Boolean(process.env.E2E_API_URL) || !local.test(baseURL ?? ''), 'Только локальные синтетические данные');
  const proof = process.env.TOPREPET_AI_STUDY_PROOF;
  const before = process.env.TOPREPET_AI_STUDY_BEFORE;
  const field = 'Сообщение ИИ-помощнику';
  const photoNote = 'Фото недоступны.';
  const empty = '/learn?' + new URLSearchParams({ subject, q: 'несуществующееслово' });
  const clickAsk = async (target: typeof page) => {
    await target.getByRole('link', { name: 'Спросить ИИ', exact: true }).click();
    await expect(target.getByRole('textbox', { name: field })).toBeVisible();
    await expect(target.getByRole('button',{name:'Прикрепить фото задания'})).toHaveCount(0);
  };
  const makeProof = async (target: typeof page, phase: string, id: string) => {
    if (!proof) return;
    await target.evaluate(async () => { await document.fonts.ready; });
    await target.screenshot({path: `${proof}/${phase}-${info.project.name}-${id}.png`,animations:'disabled',fullPage:true});
  };
  const showMatch = async (target: typeof page) => {
    const input = target.getByRole('textbox', { name: field });
    await input.fill(question);
    await target.getByRole('button', { name: 'Отправить', exact: true }).click();
    const card = target.locator('.as-matches .tutor-card').first();
    await expect(card).toBeVisible();
    await card.scrollIntoViewIfNeeded();
  };
  await page.context().route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  if (proof && before && local.test(before)) {
    const viewport = page.viewportSize()!;
    const context = await browser.newContext({ baseURL: before, viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, reducedMotion:'reduce' });
    await context.route('**/*', route => new URL(route.request().url()).origin === before ? route.continue() : route.abort());
    const baseline = await context.newPage();
    await login(baseline, 'student');
    await baseline.goto(empty);
    await expect(baseline.getByText('Таких тестов пока нет', { exact: true })).toBeVisible();
    await makeProof(baseline, 'before', 'study-empty');
    await baseline.goto(filtered);
    await expect(baseline.getByRole('link', { name: 'Проценты от числа', exact: true })).toBeVisible();
    await makeProof(baseline, 'before', 'study');
    await clickAsk(baseline);
    await makeProof(baseline, 'before', 'assistant');
    await showMatch(baseline);
    await makeProof(baseline, 'before', 'match');
    await context.close();
  }

  await login(page, 'student');
  await page.goto(empty);
  await expect(page.getByText('Темы не найдены', { exact: true })).toBeVisible();
  await makeProof(page, 'after', 'study-empty');
  await page.getByRole('button', { name: 'Сбросить поиск', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Поиск по темам' })).toHaveValue('');

  await page.goto(filtered);
  const study = page.getByRole('searchbox', { name: 'Поиск по темам' });
  await expect(page.getByRole('link', { name: 'Проценты от числа', exact: true })).toBeVisible();
  await makeProof(page, 'after', 'study');
  await clickAsk(page);
  const header = page.locator('.as-head');
  const back = header.getByRole('link', { name: 'К разборам заданий', exact: true });
  await expect(header.getByText(photoNote, { exact: true })).toHaveCount(0);
  await expect(page.locator('.as-compose').getByText(photoNote, { exact: false })).toHaveCount(0);
  await expect(back).toHaveAttribute('href', filtered);
  const [arrow, heading] = await Promise.all([back.boundingBox(), header.getByRole('heading').boundingBox()]);
  expect(arrow!.x + arrow!.width).toBeLessThan(heading!.x);
  await expectNoHorizontalScroll(page);
  await makeProof(page, 'after', 'assistant');

  await back.click();
  await expect(page).toHaveURL(url => url.pathname === '/learn' && url.searchParams.get('subject') === subject && url.searchParams.get('q') === search);
  await expect(study).toHaveValue(search);
  await expect(page.getByRole('link', { name: 'Проценты от числа', exact: true })).toBeVisible();
  await clickAsk(page);
  await showMatch(page);
  const match = page.locator('.as-match').first();
  const profile = match.locator('a.tutor-card');
  await expect(match.getByRole('link', { name: 'Открыть анкету', exact: true })).toHaveCount(0);
  await expect(match.getByRole('link', { name: 'Написать', exact: true })).toBeVisible();
  const href = await profile.getAttribute('href');
  expect(href).toMatch(/^\/teachers\//);
  await makeProof(page, 'after', 'match');
  await profile.click();
  await expect(page).toHaveURL(url => url.pathname === href);
});
