import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import { chooseStudySubject, fillQuiz, percentages, quizSubmit, scoreText } from './study-answers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.skip(Boolean(process.env.E2E_API_URL), 'Uses local demo history.');

test('subject list uses flat readable rows and keeps filters, practice and result', async ({ page }) => {
  await page.goto('/learn');
  await chooseStudySubject(page, 'Математика');
  await page.getByRole('searchbox', { name: 'Поиск по темам' }).fill('Проценты от числа');
  const topic = page.getByRole('link', { name: 'Проценты от числа', exact: true });
  await expect(topic).toBeVisible();
  const appearance = await topic.evaluate(node => {
    const cs = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return { shadow: cs.boxShadow, radius: parseFloat(cs.borderRadius), height: rect.height, right: node.querySelector('svg') !== null };
  });
  expect(appearance.shadow).toBe('none');
  expect(appearance.radius).toBeGreaterThan(0);
  expect(appearance.height).toBeGreaterThanOrEqual(43.9);
  expect(appearance.right).toBe(true);
  await expectNoHorizontalScroll(page);
  await topic.click();
  await expect(page).toHaveURL(/\/learn\/math\/percent\/?$/);
  await fillQuiz(page, percentages.quiz);
  await quizSubmit(page).click();
  await expect(page.getByText(scoreText(percentages.quiz.length, percentages.quiz))).toBeVisible();
  await page.goBack();
  await expect(topic).toBeVisible();
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveText('Математика');
  await expect(page.getByRole('searchbox', { name: 'Поиск по темам' })).toHaveValue('Проценты от числа');
});

test('student profile uses one surface, retains every destination, and no duplicate assistant shortcut', async ({ page }) => {
  await login(page, 'student');
  const profile = '/me/account';
  await page.goto(profile);
  const sections = page.getByRole('main').getByRole('navigation', { name: 'Разделы кабинета', exact: true });
  const links = [
    ['Тестирование','/learn'], ['Мои занятия','/me/lessons'], ['Доступ и чеки','/account/subscription'],
    ['История обучения','/me/history'], ['Моя подготовка','/me/practice'], ['Мои заявки','/me/requests'], ['Мои репетиторы','/me/tutors'],
    ['Уведомления','/me/notifications'],
  ] as const;
  await expect(sections.getByRole('link')).toHaveCount(links.length);
  if ((page.viewportSize()?.width ?? 0) > 760) {
    const geometry = await sections.evaluate(node => {
      const children = Array.from(node.querySelectorAll('a'));
      return { shadows: children.map(c=>getComputedStyle(c).boxShadow), transparent: children.every(c=>getComputedStyle(c).backgroundColor==='rgba(0, 0, 0, 0)'), lastWidth: children.at(-1)!.getBoundingClientRect().width, firstWidth: children[0].getBoundingClientRect().width };
    });
    expect(geometry.shadows.every(s => s === 'none')).toBe(true);
    expect(geometry.transparent).toBe(true);
    // Eight routes fill four pairs; only an unpaired final route should span both columns.
    expect(Math.abs(geometry.lastWidth - geometry.firstWidth)).toBeLessThan(2);
    await expect(page.getByRole('navigation', { name: 'Быстрые действия' }).getByRole('link', { name: 'Создать заявку' })).toBeVisible();
    await expect(page.getByRole('complementary', { name:'Кабинет' }).getByRole('link', { name:'ИИ-помощник' })).toBeVisible();
  } else {
    await expect(page.getByRole('navigation',{name:'Разделы',exact:true}).getByRole('link',{name:'ИИ-помощник'})).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
  for (const [label,path] of links) {
    await sections.getByRole('link', { name: label, exact: true }).click();
    await expect.poll(()=>new URL(page.url()).pathname.replace(/\/$/, '')).toBe(path);
    await page.goto(profile);
  }
});
