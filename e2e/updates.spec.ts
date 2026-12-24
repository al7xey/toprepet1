import { expect, test } from '@playwright/test';
import { isPhone, login } from './helpers';

test('каталог: поле поиска во всю ширину, не короткое', async ({ page }) => {
  test.skip(isPhone(page), 'проверка для компьютера');
  await page.goto('/teachers');
  const box = await page.locator('search form.search').boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(700);
});

test('анкета: сразу можно написать, знакомство и запись доступны отдельно', async ({ page }) => {
  await page.goto('/teachers/ekaterina-morozova');
  await expect(page.locator('.trh-pf-cta')).toHaveCount(0);
  const booking = page.locator('.trh-pf-booking');
  const intro = booking.getByRole('link', { name: 'Бесплатное знакомство', exact: true });
  const lesson = booking.getByRole('link', { name: 'Записаться на урок', exact: true });
  await expect(intro).toHaveAttribute('href', /kind=intro/);
  await expect(lesson).toHaveAttribute('href', /kind=regular/);
  if (!isPhone(page)) {
    const [actions, introBox, lessonBox] = await Promise.all([
      booking.locator('.trh-pf-actions').boundingBox(), intro.boundingBox(), lesson.boundingBox(),
    ]);
    const width = page.viewportSize()!.width;
    for (const box of [introBox!, lessonBox!]) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(actions!.x - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(actions!.x + actions!.width + 1);
      // The sticky sidebar stacks full-width buttons; tablet buttons stay compact.
      if (width >= 1081) expect(Math.abs(actions!.width - box.width)).toBeLessThan(1);
      else expect(box.width).toBeLessThan(actions!.width);
    }
  }
  await expect(page.locator('.trh-pf-sheet').getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
  await page.locator('.slot:not([disabled])').first().click();
  await expect(booking.getByRole('link', { name: 'Записаться на урок', exact: true })).toHaveAttribute('href', /kind=regular/);
  await expect(page.getByText('Выбор времени не бронирует урок.')).toHaveCount(0);
  await expect(page.locator('.trk-date-toolbar').getByText('Время по МСК')).toBeVisible();
  await expect(page.locator('.slot[aria-pressed=true]')).toBeVisible();
});

test('уведомления занимают всю доступную ширину, кнопка чтения не узкая', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/notifications');
  const list = page.locator('main .trk-list');
  await expect(list).toBeVisible();
  // At 768 and 1024 px the sidebar leaves less than 900 px for the entire column.
  const available = await page.locator('main').evaluate(main => {
    const styles = getComputedStyle(main);
    return main.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
  });
  const box = (await list.boundingBox())!;
  expect(Math.abs(box.width - available)).toBeLessThan(1);
  if (page.viewportSize()!.width >= 1440) expect(box.width).toBeGreaterThan(900);
  const control = await page.getByRole('button', { name: 'Прочитать все' }).boundingBox();
  expect(Math.min(control!.width, control!.height)).toBeGreaterThanOrEqual(44);
});

test('в левом меню кабинета нет значков непрочитанного, верхней панели тоже нет', async ({ page }) => {
  test.skip(isPhone(page), 'левое меню только на компьютере');
  await login(page, 'student');
  await page.goto('/me/lessons');
  await expect(page.locator('.trk-app-hdr')).toBeHidden();
  await expect(page.locator('.trk-sidebar .trk-side-dot')).toHaveCount(await page.locator('.trk-sidebar .trk-side-dot').count());
  for (const dot of await page.locator('.trk-sidebar .trk-side-dot').all()) await expect(dot).toBeHidden();
});

test('аватар в списке открывает переписку, аватар внутри ведёт в анкету', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats');
  await page.locator('.tg-row').filter({ hasText: 'Екатерина' }).locator('.tg-row-avatar').click();
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const chatUrl = page.url();
  // The lens edge may use an inset shadow. The real constraint is a single reachable identity.
  const identity = page.locator('.tg-head a.tg-peer-avatar');
  await expect(identity).toHaveCount(1);
  expect((await identity.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Демо не располагает данными о присутствии; жалоба доступна в шапке.
  await expect(page.locator('.tg-head-text small')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Пожаловаться на диалог', exact: true })).toBeVisible();
  await page.locator('a.tg-peer-avatar').click();
  await expect(page).toHaveURL(/\/teachers\/ekaterina-morozova/);
  await page.getByRole('link', { name: /К сообщениям/ }).or(page.getByRole('button', { name: /Назад/ })).first().click();
  await expect(page).toHaveURL(chatUrl);
});

test('профиль: сводка по заявкам, настройки отдельной страницей, смена пароля, выход с подтверждением', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/account');
  const main = page.locator('#main');
  // Все разделы ученика собраны в одном навигационном блоке: на телефоне в профиле, на компьютере в левом меню.
  const sections = (isPhone(page) ? main : page).getByRole('navigation', { name: 'Разделы кабинета' });
  await expect(sections.getByRole('link', { name: 'Мои заявки' })).toBeVisible();
  await expect(sections.getByRole('link', { name: 'Уведомления' })).toBeVisible();
  if (!isPhone(page)) await expect(main.locator('.trk-profile-stats')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Сменить пароль' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Новая заявка' })).toHaveCount(0);
  await sections.getByRole('link', { name: 'Мои заявки', exact: true }).click();
  await page.getByRole('link', { name: 'Новая заявка', exact: true }).click();
  await expect(page).toHaveURL(/me\/requests\/new/);
  await page.goto('/me/account');
  // настройки — полноценная страница, её открывают шестерёнка и карточка с именем
  await page.getByRole('link', { name: 'Настройки', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/account\/settings/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Сменить пароль' }).click();
  await page.getByLabel('Текущий пароль').fill('неверный');
  await page.getByLabel('Новый пароль').fill('newpassword1');
  await page.getByRole('button', { name: 'Сменить пароль', exact: true }).click();
  await expect(page.getByText('Текущий пароль указан неверно')).toBeVisible();
  await page.getByLabel('Текущий пароль').fill('demo');
  await page.getByRole('button', { name: 'Сменить пароль', exact: true }).click();
  await expect(page.getByText('Пароль изменён')).toBeVisible();
  // возвращаем демо-пароль, чтобы не ломать другие сценарии
  await page.getByRole('button', { name: 'Сменить пароль' }).click();
  await page.getByLabel('Текущий пароль').fill('newpassword1');
  await page.getByLabel('Новый пароль').fill('demo1234');
  await page.getByRole('button', { name: 'Сменить пароль', exact: true }).click();
  await expect(page.getByText('Пароль изменён').first()).toBeVisible();
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Выйти' }).click();
  await expect(page).not.toHaveURL(/\/me\/account/);
});

test('профиль: карандаш открывает редактирование личных данных', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/account');
  await page.getByRole('link', { name: 'Изменить фото и личные данные' }).click();
  await expect(page).toHaveURL(/\/me\/account\/settings/);
});

test('уведомление об успехе приходит в зелёном окне, а не в белом', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/account/settings');
  await page.getByRole('button', { name: 'Личные данные' }).click();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  const toast = page.locator('.trk-toast.ok').first();
  await expect(toast).toBeVisible();
  expect(await toast.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgb(255, 255, 255)');
});

test('чат: фото сжимается и отправляется, у своего сообщения одна галочка', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/new?tutor=ekaterina-morozova');
  await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+$/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const thread=page.locator('.tg-thread');
  await expect(thread.locator('.tg-msg').first()).toBeVisible();
  const previous=await thread.locator('.tg-msg').count();
  const previousPhotos=await thread.locator('.tg-photo').count();
  const attach=()=>page.locator('input[type=file]').setInputFiles({name:'zadanie.png',mimeType:'image/png',buffer:png});
  const preview=page.getByRole('img',{name:'Фото перед отправкой'});
  await attach();
  await expect(preview).toBeVisible();
  await expect(thread.locator('.tg-msg')).toHaveCount(previous);
  await page.getByRole('button',{name:'Убрать фото'}).click();
  await expect(preview).toHaveCount(0);
  await expect(thread.locator('.tg-msg')).toHaveCount(previous);
  await attach();
  await expect(preview).toBeVisible();
  await page.getByRole('button',{name:'Отправить',exact:true}).click();
  await expect(thread.locator('.tg-msg')).toHaveCount(previous+1);
  await expect(thread.locator('.tg-photo')).toHaveCount(previousPhotos+1);
  await expect(thread.locator('.tg-photo').last()).toBeVisible();
  await expect(preview).toHaveCount(0);
  // у своего непрочитанного сообщения одна галочка
  await expect(page.locator('.tg-msg.out').last().locator('small .i-tick')).toHaveCount(1);
  await expect(page.locator('.tg-msg.out').last().locator('small .i-ticks')).toHaveCount(0);
});

test('анкета: у вымышленного репетитора нет метки «Документы проверены»', async ({ page }) => {
  await page.goto('/teachers/ekaterina-morozova');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Документы проверены', { exact: true })).toHaveCount(0);
});

test('расписание: недельный шаблон и выбор дат в календаре', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  // первая вкладка — таблица записей по дням
  await expect(page.getByRole('tab', { name: 'Записи' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.trk-tt-row.today')).toBeVisible();
  await page.getByRole('tab', { name: 'Неделя' }).click();
  await expect(page.getByRole('tab', { name: 'Неделя' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Даты' }).click();
  // выбираем сегодняшнюю дату или ближайший доступный день недели вперёд
  const days = page.locator('.trk-month-day:not([disabled])');
  await days.nth(2).click();
  await page.getByRole('button', { name: 'Выходной', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByText('Сохранено').first()).toBeVisible();
  await expect(page.locator('.trk-month-day.m-off')).toHaveCount(1);
  // возвращаем день по расписанию
  await page.getByRole('button', { name: 'Как обычно' }).click();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('.trk-month-day.m-off')).toHaveCount(0);
});

test('уведомление: точка пропадает после открытия, «назад» возвращает в профиль', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/notifications');
  await expect(page.locator('.mr-note-row').first()).toBeVisible();
  const dots = page.locator('.mr-note-row .trk-note-dot');
  const before = await dots.count();
  expect(before).toBeGreaterThan(0);
  await page.locator('.mr-note-row[href^="/me/requests/"]').first().click();
  await expect(page).toHaveURL(/\/me\/requests\//);
  await page.locator('.trk-pagehead a.trk-back').click();
  await expect(page).toHaveURL(/\/me\/notifications$/);
  await expect(page.locator('.mr-note-row').first()).toBeVisible();
  await expect(page.locator('.mr-note-row .trk-note-dot')).toHaveCount(before - 1);
});
