import { expect, test } from '@playwright/test';
import { login, logout } from './helpers';

test.describe('учебная история, помощник и дополнительные функции', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
  });

  test('итог занятия, задание, проверка, передача истории и отзыв доступа', async ({ page }) => {
    await login(page, 'tutor');
    await page.goto('/tutor/lessons/l-4');
    await page.getByLabel('Что разобрали').fill('Past Simple и неправильные глаголы');
    await page.getByLabel('Какие трудности остались').fill('Путает формы глаголов');
    await page.getByLabel('Следующее задание').fill('Составить 10 предложений в Past Simple');
    await page.getByRole('button', { name: 'Сохранить итог' }).click();
    await expect(page.getByText('Задание выдано')).toBeVisible();

    await logout(page);
    await login(page, 'student');
    await page.goto('/me/lessons/l-4');
    await expect(page.getByText('Past Simple и неправильные глаголы')).toBeVisible();
    await page.getByLabel('Ваш ответ на задание').fill('I went to school. She saw a film.');
    await page.getByRole('button', { name: 'Отправить ответ' }).click();
    await expect(page.getByText('Ответ отправлен, ждёт проверки').first()).toBeVisible();

    await logout(page);
    await login(page, 'tutor');
    await page.goto('/tutor/lessons/l-4');
    await expect(page.getByText('I went to school. She saw a film.')).toBeVisible();
    await page.getByLabel('Комментарий ученику').fill('Верно');
    await page.getByRole('button', { name: 'Принять задание' }).click();
    await expect(page.getByText('Задание проверено').first()).toBeVisible();

    await logout(page);
    await login(page, 'student');
    await page.goto('/me/history');
    await expect(page.getByText('Количество занятий не показывает')).toBeVisible();
    await page.getByLabel('Выбрать для передачи').check();
    await page.getByRole('button', { name: 'Передать другому репетитору' }).click();
    await page.getByLabel('Репетитор', { exact: true }).selectOption('anna-sokolova');
    await page.getByRole('button', { name: 'Передать', exact: true }).click();
    await expect(page.getByText('Кто видит ваши записи')).toBeVisible();

    await logout(page);
    await login(page, 'anna@toprepet.ru');
    await page.goto('/tutor/history');
    await expect(page.getByText('Past Simple и неправильные глаголы')).toBeVisible();
    await expect(page.getByText('I went to school')).toHaveCount(0);

    await logout(page);
    await login(page, 'student');
    await page.goto('/me/history');
    await page.getByRole('button', { name: 'Отозвать доступ' }).click();
    await logout(page);
    await login(page, 'anna@toprepet.ru');
    await page.goto('/tutor/history');
    await expect(page.getByText('Пока никто не поделился')).toBeVisible();
  });

  test('план занятия подтверждает репетитор, ученик видит его после отправки', async ({ page }) => {
    await login(page, 'tutor');
    await page.goto('/tutor/lessons/l-1');
    await page.getByLabel('Тема занятия').fill('Past Simple');
    await page.getByRole('button', { name: 'Составить черновик плана' }).click();
    await expect(page.getByText('Шаблон без нейросети')).toBeVisible();
    await page.getByRole('button', { name: 'Сохранить и показать ученику' }).click();
    await logout(page);
    await login(page, 'student');
    await page.goto('/me/lessons/l-1');
    await expect(page.getByText('План занятия')).toBeVisible();
  });

  test('избранное, «готов помочь сейчас» и материалы в анкете', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/teachers/anna-sokolova');
    await page.getByRole('button', { name: 'В избранное' }).click();
    await expect(page.getByRole('button', { name: 'В избранном' })).toBeVisible();
    await page.goto('/me/favorites');
    await expect(page.getByText('Анна Соколова')).toBeVisible();

    await logout(page);
    await login(page, 'tutor');
    await page.goto('/tutor/lessons');
    await page.getByRole('button', { name: '30 минут' }).click();
    await expect(page.getByText(/Включено до/)).toBeVisible();
    await page.goto('/tutor/materials');
    await page.getByLabel('Название').fill('Past Simple: шпаргалка');
    await page.getByLabel('Текст материала').fill('Правильные глаголы получают окончание -ed.');
    await page.getByRole('button', { name: 'Добавить в анкету' }).click();

    await logout(page);
    await page.goto('/ready');
    await expect(page.getByText('Екатерина Морозова')).toBeVisible();
    await page.goto('/teachers/ekaterina-morozova');
    await expect(page.getByText('Бесплатные материалы')).toBeVisible();
  });

  test('помощник подбирает анкету и создаёт заявку только после подтверждения', async ({ page }) => {
    await login(page, 'student');
    await page.goto('/assistant');
    await expect(page).toHaveURL(/\/me\/chats\/assistant/);
    await expect(page.getByText('Я помощник TopRepet').first()).toBeVisible();
    const box = page.getByLabel('Сообщение помощнику');
    await box.fill('Подбери репетитора по химии для 9 класса, ОГЭ');
    await box.press('Enter');
    await expect(page.getByText('Михаил Орлов').first()).toBeVisible();
    await expect(page.getByText('Ответ по правилам сайта, нейросеть недоступна').first()).toBeVisible();
    await page.getByRole('button', { name: 'Создать заявку' }).click();
    await page.getByRole('button', { name: 'Опубликовать' }).click();
    await expect(page.getByRole('link', { name: 'Открыть заявку' })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Михаил Орлов').first()).toBeVisible();
  });

  test('администратор видит простые метрики без денег', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/metrics');
    await expect(page.getByRole('heading', { name: 'Метрики' })).toBeVisible();
    await expect(page.getByText('анкет опубликовано')).toBeVisible();
    await expect(page.getByText(/Оно не показывает, выросли ли знания/)).toBeVisible();
  });
});
