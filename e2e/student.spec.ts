import { expect, test } from '@playwright/test';
import { login, logout } from './helpers';

test.describe('ученик', () => {
  test('запись на урок с прямой оплатой преподавателю, затем отмена', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/teachers/ekaterina-morozova/');
    await page.locator('.slot:not([disabled])').first().click();
    await page.getByRole('link', { name: 'Записаться' }).first().click();
    await expect(page).toHaveURL(/\/book\/ekaterina-morozova/);
    await expect(page.getByText('Оплата напрямую репетитору.', { exact: false })).toBeVisible();

    await page.getByText('Согласен(на) с правилами').click();
    // на загруженной машине клик может прийти до того, как форма дорисовалась: повторяем, пока запись не уйдёт
    await expect(async () => {
      await page.getByRole('button', { name: 'Записаться', exact: true }).click();
      await expect(page).toHaveURL(/\/done/, { timeout: 3000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Запись подтверждена' })).toBeVisible();
    const steps = page.locator('.trk-tracked-steps');
    await expect(steps.locator('li.current')).toHaveCount(0);
    await expect(steps.locator('li.todo > i')).toBeVisible();
    const record = (await page.getByRole('link', { name: 'Открыть запись' }).getAttribute('href'))!;
    await page.getByRole('link', { name: 'Открыть чат' }).click();
    await expect(page).toHaveURL(/\/me\/chats\/c-[^/]+$/);
    const chatId = new URL(page.url()).pathname.split('/').at(-1);
    const event = page.locator('.tg-sys').filter({ hasText: 'Запись подтверждена: урок' });
    await expect(event).toHaveCount(1);

    await logout(page);
    await login(page, 'tutor');
    await page.goto(`/tutor/chats/${chatId}`);
    await expect(event).toHaveCount(1);

    await logout(page);
    await login(page, 'student');
    await page.goto(record);
    await page.getByRole('button', { name: 'Отменить урок' }).click();
    await page.getByRole('button', { name: 'Изменились планы' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Отменить урок' }).click();
    await expect(page.getByText(/Отменён|отменён|Отменено/).first()).toBeVisible();
  });

  test('чат: контакты в сообщении не отправляются', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/chats/new?tutor=ekaterina-morozova');
    await expect(page).toHaveURL(/\/me\/chats\/[^/]+$/);
    const box = page.getByLabel('Сообщение', { exact: true });
    await expect(box).toBeVisible();
    await page.waitForLoadState('networkidle');
    await box.fill('Напишите мне в телеграм: https://t.me/someone или звоните +7 999 123-45-67');
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(page.getByText(/запрещены/)).toBeVisible();
    await box.fill('Здравствуйте! Хочу заниматься английским перед экзаменом.');
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(page.locator('.tg-thread').getByText('Хочу заниматься английским перед экзаменом.')).toBeVisible();
    // своё сообщение удаляется по долгому нажатию (на компьютере правой кнопкой) после подтверждения
    await page.locator('.tg-msg.out').last().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Удалить', exact: true }).click();
    await page.getByRole('dialog', { name: 'Удалить сообщение?' }).getByRole('button', { name: 'Удалить' }).click();
    await expect(page.locator('.tg-thread').getByText('Хочу заниматься английским перед экзаменом.')).toHaveCount(0);
  });

  test('чат: мобильное удержание открывает устойчивое меню после отпускания', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) > 760, 'Жест на телефоне');
    await login(page, 'student');
    await page.goto('/me/chats/c-1', { waitUntil: 'networkidle' });
    const message = page.locator('.tg-msg.out').last();
    const sheet = page.getByRole('dialog', { name: 'Действия с сообщением', exact: true });
    const touch = { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 200, clientY: 300 };
    await message.dispatchEvent('pointerdown', touch);
    await message.dispatchEvent('pointermove', { ...touch, clientY: 330 });
    await page.waitForTimeout(420);
    await message.dispatchEvent('pointerup', touch);
    await expect(sheet).toHaveCount(0);
    await message.dispatchEvent('pointerdown', touch);
    await expect(message).toHaveClass(/selected/);
    await expect(sheet).toHaveCount(0);
    await message.dispatchEvent('contextmenu', { clientX: 200, clientY: 300 });
    await message.dispatchEvent('pointerup', touch);
    await expect(sheet).toBeVisible();
    // Клик после отпускания и изменение viewport не должны закрывать шторку.
    await message.dispatchEvent('click');
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await expect(sheet).toBeVisible();
    const reply = sheet.getByRole('menuitem', { name: 'Ответить', exact: true });
    await reply.focus();
    await expect(reply).toHaveCSS('background-color', 'rgb(243, 244, 246)');
    await reply.click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.tg-reply')).toBeVisible();
    await expect(page.getByLabel('Сообщение', { exact: true })).toBeFocused();
    await message.dispatchEvent('pointerdown', touch);
    await expect(message).toHaveClass(/selected/);
    await message.dispatchEvent('pointerup', touch);
    await sheet.getByRole('menuitem', { name: 'Удалить', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Удалить сообщение?', exact: true });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Не сейчас' }).click();
    await expect(message).toBeVisible();
    // Настоящий touchend создаёт дополнительный click по уже открытой шторке.
    await page.evaluate(async () => { await document.fonts.ready; });
    const bounds = await message.boundingBox();
    if (!bounds) throw new Error('Сообщение не найдено');
    const touchSession = await page.context().newCDPSession(page);
    await touchSession.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }] });
    await expect(message).toHaveClass(/selected/);
    await touchSession.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(800);
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('чат: обводка ответа, пересылка и иконка вместо служебного символа', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/chats/c-1', { waitUntil: 'networkidle' });
    await page.locator('.tg-msg.out').last().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Ответить', exact: true }).click();
    await expect(page.locator('.tg-compose')).toHaveCSS('border-top-style', 'solid');
    await expect(page.locator('.tg-reply .i-reply')).toBeVisible();
    await page.getByLabel('Сообщение', { exact: true }).fill('Проверка ответа и пересылки');
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    const sent = page.locator('.tg-msg.out').last();
    await expect(sent).toContainText('Проверка ответа и пересылки');
    // Цитата без цветной полоски: имя автора сверху, текст ниже.
    await expect(sent.locator('.tg-quote .tg-quote-author')).toBeVisible();
    await expect(sent.locator('.tg-quote')).toHaveCSS('border-left-style', 'none');
    await sent.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Переслать', exact: true }).click();
    const forward = page.getByRole('dialog', { name: 'Переслать сообщение', exact: true });
    await forward.locator('.tg-forward-targets button').last().click();
    await forward.getByRole('button', { name: 'Переслать', exact: true }).click();
    await expect(forward).toHaveCount(0);
    await page.goto('/me/chats/c-2', { waitUntil: 'networkidle' });
    await expect(page.locator('.tg-msg.out').last().locator('.tg-forwarded')).toContainText('Ольга');
    await expect(page.locator('.tg-msg.out').last()).toContainText('Проверка ответа и пересылки');
    await page.goto('/me/chats', { waitUntil: 'networkidle' });
    // В списке переписок пересланное подписано автором, без стрелки.
    await expect(page.locator('.tg-row:not(.as-row) .tg-last-message').first()).toContainText('Переслано от');
    await expect(page.locator('.tg-row:not(.as-row) .tg-last-message').first()).not.toContainText('⇢');
  });

  test('сброс пароля: письмо → новый пароль → вход', async ({ page }) => {
    await page.goto('/reset-password');
    await page.locator('input[type=email]').fill('olga@mail.ru');
    await page.getByRole('button', { name: 'Отправить ссылку' }).click();
    await expect(page.getByText(/ссылк/i).first()).toBeVisible();
    // мок принимает любой токен и меняет пароль того, кто запросил сброс
    await page.goto('/reset-password?token=demo');
    await page.getByRole('button', { name: 'Сохранить пароль' }).click();
    await expect(page.getByText('Введите пароль').first()).toBeVisible();
    await page.getByLabel('Новый пароль').fill('new-password-1');
    await page.getByRole('button', { name: 'Сохранить пароль' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.locator('input[type=email]').fill('olga@mail.ru');
    await page.locator('input[type=password]').fill('wrong-pass-1');
    await page.locator('main button[type=submit]').click();
    await expect(page.getByText(/Неверн/)).toBeVisible();
    await page.locator('input[type=password]').fill('new-password-1');
    await page.locator('main button[type=submit]').click();
    await expect(page).not.toHaveURL(/\/login/);
  });

  test('отзыв и спор: ученик оставляет отзыв и сообщает о проблеме', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/lessons/l-4');
    await page.getByRole('link', { name: 'Оставить отзыв' }).click();
    await page.getByRole('button', { name: 'Отправить отзыв' }).click();
    await expect(page.getByText('Поставьте оценку')).toBeVisible();
    await page.locator('.trk-rating-star').nth(4).click();
    await page.locator('textarea').fill('Очень понятно объясняет, после урока всё стало ясно и понятно.');
    await page.getByRole('button', { name: 'Отправить отзыв' }).click();
    await expect(page).toHaveURL(/\/me\/lessons\/l-4$/);
    await expect(page.getByText('Спасибо за отзыв')).toBeVisible();

    await page.goto('/me/lessons/l-7');
    await page.getByRole('link', { name: 'Сообщить о проблеме' }).click();
    await page.getByRole('button', { name: 'Репетитор не пришёл' }).click();
    await page.locator('textarea').fill('Ждали двадцать минут, репетитор не вышел на связь.');
    await page.getByRole('button', { name: 'Отправить обращение' }).click();
    await expect(page).toHaveURL(/\/me\/disputes\//);
  });
});
