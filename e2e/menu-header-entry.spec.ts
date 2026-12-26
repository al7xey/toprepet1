import { expect, test } from '@playwright/test';
import { login } from './helpers';

const heading = (page: import('@playwright/test').Page) => page.locator('main .trk-pagehead');
const back = (page: import('@playwright/test').Page) => heading(page).locator('.trk-back');

test('Пункт бокового меню не добавляет возврат, заголовок остаётся на общей оси', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, 'tutor');
  await page.goto('/tutor/account/settings');
  await expect(back(page)).toBeVisible();
  const settings = (await heading(page).getByRole('heading', { level: 1 }).boundingBox())!;
  const backBox=(await back(page).boundingBox())!;
  expect(backBox.x+backBox.width).toBeLessThan(settings.x);
  const menu=page.getByRole('complementary',{name:'Кабинет'}).getByRole('navigation',{name:'Разделы кабинета'});
  await menu.getByRole('link', { name: 'Моя анкета', exact: true }).click();
  await expect(heading(page).getByRole('heading', { name: 'Моя анкета', exact:true })).toBeVisible();
  await expect(back(page)).toBeHidden();
  const documents = (await heading(page).getByRole('heading', { level: 1 }).boundingBox())!;
  expect(Math.abs(backBox.x - documents.x)).toBeLessThan(2);
  expect(Math.abs(settings.y - documents.y)).toBeLessThan(2);
  await page.reload();
  await expect(back(page)).toBeHidden();
});

test('Нижняя вкладка открывает корневой раздел без стрелки, у настроек стрелка остаётся', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'student');
  await page.goto('/me/account/settings');
  await expect(back(page)).toBeVisible();
  const settings = (await heading(page).getByRole('heading', { level: 1 }).boundingBox())!;
  const backBox=(await back(page).boundingBox())!;
  expect(backBox.x+backBox.width).toBeLessThan(settings.x);
  const tab = page.locator('.tab').filter({ hasText: 'Профиль' });
  await tab.click();
  await expect(heading(page).getByRole('heading', { name: 'Профиль', exact: true })).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  const profile = (await heading(page).getByRole('heading', { level: 1 }).boundingBox())!;
  expect(Math.abs(backBox.x - profile.x)).toBeLessThan(2);
  expect(Math.abs(settings.y - profile.y)).toBeLessThan(2);
  await page.goto('/me/lessons/l-1');
  await expect(back(page)).toBeVisible();
});

test('Вне мобильного меню сохраняется выход из раздела документов к анкете', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'tutor');
  await page.goto('/tutor/documents/');
  await expect(heading(page).getByRole('heading', { name: 'Документы' })).toBeVisible();
  await expect(back(page)).toBeVisible();
  await back(page).click();
  await expect(page).toHaveURL(/\/tutor\/profile\/?$/);
});

test('Низкое окно кабинета: выбранный раздел прокручивается, профиль остаётся внизу', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 320 });
  await login(page, 'tutor');
  await page.goto('/tutor/profile');
  const sidebar = page.getByRole('complementary', { name: 'Кабинет' });
  const menu = sidebar.getByRole('navigation', { name: 'Разделы кабинета' });
  const profile = sidebar.getByRole('link', { name: /^Профиль,/ });
  await expect(menu.getByRole('link', { name: 'Моя анкета', exact: true })).toBeInViewport({ ratio: 1 });
  expect(await menu.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(profile).toBeInViewport({ ratio: 1 });
  await expect(sidebar.getByRole('link', { name: 'TopRepet, главная' })).toBeInViewport({ ratio: 1 });
});

test('Свёрнутое меню кабинета сохраняет ссылки и состояние после перезагрузки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, 'student');
  const sidebar = page.getByRole('complementary', { name: 'Кабинет' });
  const profile = sidebar.getByRole('link', { name: /^Профиль,/ });
  const collapse = sidebar.getByRole('button', { name: 'Свернуть меню' });
  const expand = sidebar.getByRole('button', { name: 'Развернуть меню' });
  const expandedWidth = (await sidebar.boundingBox())!.width;
  await expect(profile.locator('.avatar')).toBeVisible();
  await expect(profile.locator('.trk-sidebar-account-text')).toBeVisible();
  await expect(profile).toHaveCSS('outline-style', 'none');
  await profile.hover();
  await expect(profile).toHaveCSS('outline-style', 'solid');
  await collapse.press('Enter');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  expect((await sidebar.boundingBox())!.width).toBeLessThan(expandedWidth / 2);
  await expect(profile.locator('.trk-sidebar-account-text')).toBeHidden();
  await expect(sidebar.getByRole('link', {name:'TopRepet, главная'})).toHaveCount(0);
  const [avatarLink, toggle] = await Promise.all([profile.boundingBox(), expand.boundingBox()]);
  expect(avatarLink!.width).toBeCloseTo(avatarLink!.height);
  expect(avatarLink!.x).toBeCloseTo(toggle!.x);
  expect(avatarLink!.y).toBeGreaterThan(toggle!.y);
  await sidebar.getByRole('link', { name: 'Заявки', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/requests\/?$/);
  await page.reload();
  await expect(expand).toBeVisible();
  await profile.click();
  await expect(profile).toHaveAttribute('aria-current', 'page');
  await expand.click();
  await expect(profile.locator('.trk-sidebar-account-text')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sidebar).toBeHidden();
  await expect(page.locator('.trk-tabbar')).toBeVisible();
});

test('Боковая линза движется к другой строке и возвращается к открытому разделу', async ({page,isMobile}) => {
  test.skip(isMobile, 'Наведение мыши');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await login(page,'student');
  await page.goto('/me/requests');
  const nav = page.getByRole('navigation', {name:'Разделы кабинета'});
  const active = nav.getByRole('link', {name:'Заявки',exact:true});
  const target = nav.getByRole('link', {name:'Занятия',exact:true});
  const lens = nav.locator('.trk-side-pill');
  const distance = async (item: typeof active) => Math.abs((await lens.boundingBox())!.y - (await item.boundingBox())!.y);
  await expect.poll(() => distance(active)).toBeLessThan(2);
  await expect(lens).toHaveCSS('transition-property', /transform/);
  await target.hover();
  await expect.poll(() => distance(target)).toBeLessThan(2);
  await expect(active).toHaveAttribute('aria-current','page');
  await page.mouse.move(0,0);
  await expect.poll(() => distance(active)).toBeLessThan(2);
});

test('Мобильное публичное меню показывает активный раздел и открывает тесты без стрелки', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/teachers');
  const open = page.getByRole('button', { name: 'Открыть меню' });
  await open.click();
  const menu = page.getByRole('dialog', { name: 'Меню сайта' }).getByRole('navigation', { name: 'Меню' });
  const tutors = menu.getByRole('link', { name: 'Репетиторы' });
  await expect(tutors).toHaveAttribute('aria-current', 'page');
  await expect(tutors).toHaveCSS('min-height', '48px');
  await menu.getByRole('link', { name: 'Тесты', exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/?$/);
  await expect(back(page)).toHaveCount(0);
  await expect(menu).toHaveCount(0);
});

test('Публичное меню на телефоне сохраняет главную и открывает регистрацию через вход', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/assistant/');
  const desktop = page.getByRole('navigation', { name: 'Разделы сайта' });
  const expected = ['Главная', 'Репетиторы', 'ИИ-помощник', 'Тесты'];
  await expect(desktop.getByRole('link')).toHaveText(expected.slice(1));
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 667, height: 360 }, { width: 768, height: 700 }]) {
    await page.setViewportSize(viewport);
    const trigger = page.getByRole('button', { name: 'Открыть меню' });
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Меню сайта' });
    await expect(dialog.getByRole('navigation', { name: 'Меню' }).getByRole('link')).toHaveText(expected);
    await expect(dialog.getByRole('link', { name: 'ИИ-помощник' })).toHaveAttribute('aria-current', 'page');
    await expect(dialog.getByRole('link', { name: 'Войти' })).toHaveCount(1);
    await dialog.getByRole('link', { name: 'Войти' }).click({ trial: true });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page.getByRole('dialog', { name: 'Меню сайта' }).getByRole('link', { name: 'Войти' }).click();
  await page.getByRole('link', { name: 'Зарегистрироваться' }).click();
  await expect(page).toHaveURL(/\/signup/);
});
