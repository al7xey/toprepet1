import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test.describe('репетитор и администратор', () => {
  test('регистрация → немедленная публикация → просмотр администратором', async ({ page }) => {
    await page.goto('/signup');
    await page.getByText('Хочу преподавать').click();
    await page.locator('input:not([type]), input[autocomplete=name]').first().fill('Ирина Тестова');
    await page.locator('input[type=email]').fill('irina.tutor@mail.ru');
    await page.getByLabel('Пароль', { exact: true }).fill('Strong-local-test-42!');
    await page.getByLabel('Повторите пароль', { exact: true }).fill('Strong-local-test-42!');
    await page.getByText(/Принимаю/).click();
    await page.getByRole('button', { name: 'Создать аккаунт' }).click();
    // Подтверждение почты отключено: новый репетитор сразу попадает в анкету.
    await expect(page).toHaveURL(/\/tutor\/profile\/edit/);

    // шаг 1: пустые поля не пропускают дальше
    await page.getByRole('button', { name: 'Дальше' }).click();
    await expect(page.getByText('Напишите, чем вы занимаетесь')).toBeVisible();
    await page.getByLabel('Коротко о вас').fill('Репетитор по математике для школьников');
    const bio = Array.from({ length: 14 }, (_, i) =>
      'Тема ' + (i + 1) + '. Разбираем на занятиях задачи по математике, решаем уравнения, строим графики, работаем над ошибками, закрепляем материал короткими тестами и вместе проверяем домашние задания.',
    ).join('\n');
    await page.getByRole('textbox', { name: 'О себе', exact: true }).fill(bio);
    await page.getByRole('button', { name: 'Дальше' }).click();

    // шаг 2
    await page.getByRole('button', { name: 'Математика', exact: true }).click();
    await page.getByRole('button', { name: '5–9 класс' }).click();
    await page.getByLabel('Опыт преподавания').selectOption({ label: '3–5 лет' });
    await page.getByRole('button', { name: 'Дальше' }).click();

    // шаг 3: цена
    await page.getByLabel('Цена за урок, ₽').fill('1800');
    await page.getByRole('button', { name: 'Дальше' }).click();

    // шаг 4: хотя бы одно время
    await page.getByRole('button', { name: 'Дальше' }).click();
    await expect(page.getByText('Откройте хотя бы одно время')).toBeVisible();
    await page.getByRole('button', { name: 'Добавить время' }).first().click();
    await page.getByRole('button', { name: 'Дальше' }).click();

    // шаг 5
    await page.getByRole('button', { name: 'Опубликовать анкету' }).click();
    await expect(page).toHaveURL(/\/tutor\/profile$/);
    await logout(page);

    // Администратор видит уже опубликованную анкету.
    await login(page, 'admin');
    await page.goto('/admin/profiles?status=review');
    await page.getByLabel('Поиск анкеты').fill('Ирина Тестова');
    const entry = page.getByRole('button', { name: 'Открыть анкету: Ирина Тестова' });
    await expect(entry).toContainText('Видна, ждёт проверки');
    await entry.press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog.locator('summary', { hasText: 'Содержание анкеты' }).press('Enter');
    await expect(dialog.getByText('Тема 14.')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await dialog.getByRole('button', { name: 'Оставить в каталоге' }).press('Enter');
    await expect(entry).toHaveCount(0);
    const reset = page.getByRole('button', { name: 'Показать все анкеты' });
    await expect(reset).toBeFocused();
    await expect(reset).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('.trk-admin-row').first()).toBeFocused();
    await page.reload();
    await expect(entry).toBeVisible();
    await expect(entry).not.toContainText('ждёт проверки');
    await logout(page);

    // анкета появилась в каталоге
    await page.goto('/teachers/');
    await page.getByRole('searchbox').fill('Ирина');
    await page.getByRole('searchbox').press('Enter');
    await expect(page.locator('a.tc', { hasText: 'Ирина' }).first()).toBeVisible();
  });

  test('спор: репетитор отвечает, администратор принимает решение, отзыв публикуется', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/me/lessons/l-4/review');
    await page.locator('.trk-rating-star').nth(4).click();
    await page.locator('textarea').fill('Очень понятно объясняет, после урока всё стало ясно и понятно.');
    await page.getByRole('button', { name: 'Отправить отзыв' }).click();
    await expect(page.getByText('Спасибо за отзыв')).toBeVisible();
    await page.goto('/me/lessons/l-7');
    await page.getByRole('link', { name: 'Сообщить о проблеме' }).click();
    await page.getByRole('button', { name: 'Репетитор не пришёл' }).click();
    await page.locator('textarea').fill('Ждали двадцать минут, репетитор не вышел на связь.');
    await page.getByRole('button', { name: 'Отправить обращение' }).click();
    await expect(page).toHaveURL(/\/me\/disputes\/([^/]+)/);
    const disputeId = page.url().split('/disputes/')[1];
    await logout(page);

    await login(page, 'tutor');
    await page.goto('/tutor/notifications');
    await expect(page.getByText('Ученик сообщил о проблеме')).toBeVisible();
    await page.goto(`/tutor/disputes/${disputeId}`);
    await page.locator('textarea').fill('Я была на связи в назначенное время, ученик не подключился.');
    await page.getByRole('button', { name: 'Отправить ответ' }).click();
    await expect(page.getByText(/Ответ отправлен/).first()).toBeVisible();
    await logout(page);

    await login(page, 'admin');
    await page.goto('/admin/disputes');
    await page.getByRole('button', { name: 'Решить в пользу ученика' }).first().click();
    await page.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(page.getByText('Открытых споров нет')).toBeVisible();
    await page.goto('/admin/reviews');
    await page.getByRole('button', { name: 'Опубликовать' }).first().click();
    await expect(page.getByText('Очередь пуста')).toBeVisible();
  });
});
