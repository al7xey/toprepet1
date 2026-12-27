import { expect, test, type Page } from '@playwright/test';
import type { GuestAssistantInput } from '../frontend/src/new-design/api/types';

const apiOrigin = process.env.E2E_API_URL;
const storageKey = 'toprepet-guest-assistant-v1';

async function openHistory(page: Page) {
  await expect(page.getByRole('textbox', { name: 'Сообщение помощнику' })).toBeVisible();
  const panel = page.getByRole('complementary', { name: 'История гостевых чатов' });
  if (!await panel.isVisible()) await page.getByRole('button', { name: /^История/ }).click();
  await expect(panel).toBeVisible();
  return panel;
}

async function ask(page: Page, text: string) {
  const box = page.getByRole('textbox', { name: 'Сообщение помощнику' });
  await box.fill(text);
  await page.getByRole('button', { name: 'Отправить сообщение' }).click();
}

test('Гостевые чаты восстанавливаются, переключаются и удаляются в этом браузере', async ({ page }) => {
  test.skip(Boolean(apiOrigin), 'Демонстрационные ответы, без внешнего API');
  await page.goto('/assistant/');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('ИИ-помощник');
  await expect(page.getByText('Вопрос и последние сообщения передаются ИИ', { exact: false })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Конфиденциальность' })).toBeHidden();
  for (const name of ['История', 'Новый чат']) {
    await expect(page.getByRole('button', { name, exact:true }).locator('.i, svg')).toHaveCount(0);
  }
  await expect(page.getByRole('button', {name:'Новый чат'})).toHaveCount(0);
  const historyPanel = await openHistory(page);
  const privacy = historyPanel.getByRole('button', { name: 'Конфиденциальность' });
  await privacy.click();
  const info = page.getByRole('dialog', { name: 'Конфиденциальность чата' });
  await expect(info.getByText('Сообщения не отправляются внешнему сервису.', { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(privacy).toBeFocused();
  await historyPanel.getByRole('button', { name: 'К чату' }).click();
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Как найти процент от числа?' }).click();
  await expect(page.locator('.guest-message.assistant')).toHaveCount(0);
  await expect(page.locator('.guest-compose textarea')).toHaveValue('Как найти процент от числа?');
  await page.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
  await expect(page.locator('.guest-message.assistant p').last()).not.toBeEmpty();
  await page.getByRole('button', { name: 'Новый чат' }).click();
  await expect(page.getByRole('heading', { name: 'Разберите задание' })).toBeFocused();
  await expect(page.getByRole('log')).toBeHidden();
  await ask(page, 'Объясни чётные числа');
  await expect(page.locator('.guest-message.assistant p').last()).not.toBeEmpty();

  await page.reload();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Объясни чётные числа' })).toBeVisible();
  const panel = await openHistory(page);
  await expect(panel.getByRole('button', { name: 'Объясни чётные числа', exact: true })).toHaveAttribute('aria-current', 'true');
  const saved = panel.getByRole('button', { name: 'Как найти процент от числа?', exact: true });
  await expect(saved.locator('.i, svg')).toHaveCount(0);
  await saved.click();
  await expect(page.getByRole('log')).toContainText('Как найти процент от числа?');
  await expect(page.getByRole('log')).not.toContainText('Объясни чётные числа');

  await openHistory(page);
  await panel.getByRole('button', { name: 'Удалить чат: Объясни чётные числа' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('Удалить чат?');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await panel.getByRole('button', { name: 'Удалить чат: Объясни чётные числа' }).click();
  await dialog.getByRole('button', { name: 'Удалить чат', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Объясни чётные числа', exact: true })).toHaveCount(0);
  await page.reload();
  await openHistory(page);
  await expect(panel.getByRole('button', { name: 'Объясни чётные числа', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Как найти процент от числа?', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'К чату' }).click();
  const link = page.getByRole('link', { name: 'Войти, чтобы прикрепить фото', exact: true });
  await expect(link).toHaveAttribute('href', '/login?next=%2Fme%2Fchats%2Fassistant');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual((await page.viewportSize())!.width + 1);
});

test('без доступного локального хранилища чат работает и явно предупреждает о сроке хранения', async ({ page }) => {
  test.skip(Boolean(apiOrigin), 'Изолированное демо');
  await page.addInitScript((key) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Storage blocked');
      return set.call(this, name, value);
    };
  }, storageKey);
  await page.goto('/assistant/');
  await ask(page, 'Что такое проценты?');
  const historyPanel = await openHistory(page);
  await historyPanel.getByRole('button', { name: 'Конфиденциальность' }).click();
  await expect(page.getByText('История доступна только до закрытия страницы.', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await historyPanel.getByRole('button', { name: 'К чату' }).click();
  await expect(page.locator('.guest-message.assistant p')).not.toBeEmpty();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Разберите задание' })).toBeVisible();
  await expect(page.getByRole('log')).toBeHidden();
});

test('HTTP отправляет только текст с 6 последними сообщениями, а ошибка не становится ответом', async ({ page }) => {
  test.skip(!apiOrigin, 'Нужна локальная сборка VITE_API_URL + E2E_API_URL');
  const sent: GuestAssistantInput[] = [];
  let unblock!: () => void;
  const wait = new Promise<void>(resolve => { unblock = resolve; });
  await page.route(url => url.origin === new URL(apiOrigin!).origin, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const headers = {
      'access-control-allow-origin': req.headers().origin ?? '*',
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path.endsWith('/auth/me')) return route.fulfill({ status: 401, headers, json: { message: 'Гость' } });
    if (path.endsWith('/assistant/guest/messages') && req.method() === 'POST') {
      const body = req.postDataJSON() as GuestAssistantInput;
      sent.push(body);
      if (sent.length === 1) {
        await wait;
        return route.fulfill({ status: 503, headers, json: { message: 'Временно недоступно' } });
      }
      return route.fulfill({ headers, json: {
        text: `Проверочный ответ: ${body.text}`, source: 'gigachat',
        subjectCatalogUrl: sent.length === 3 ? 'https://example.invalid/unsafe' : '/teachers?subject=' + encodeURIComponent('Математика'),
      } });
    }
    return route.fulfill({ status: 404, headers, json: {} });
  });
  await page.goto('/assistant/');
  await page.getByRole('textbox', { name: 'Сообщение помощнику' }).waitFor();
  const disclosure = page.getByText('Вопрос и последние сообщения передаются ИИ. Не вводите личные данные.', { exact: true });
  await expect(disclosure).toBeVisible();
  expect(sent).toHaveLength(0);
  await ask(page, 'Задача 1');
  await expect(disclosure).toBeHidden();
  await expect(page.getByText('Готовлю ответ…')).toBeVisible();
  await page.getByRole('textbox', { name: 'Сообщение помощнику' }).fill('Не дублировать');
  await expect(page.getByRole('button', { name: 'Отправить сообщение' })).toBeDisabled();
  unblock();
  await expect(page.getByRole('alert')).toContainText('Не удалось получить ответ');
  await expect(page.locator('.guest-message.assistant')).toHaveCount(0);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.locator('.guest-message.assistant')).toHaveText(/Проверочный ответ: Задача 1/);
  expect(sent.slice(0, 2)).toEqual([{ text: 'Задача 1', history: [] }, { text: 'Задача 1', history: [] }]);

  for (let n = 2; n <= 5; n++) {
    await ask(page, `Задача ${n}`);
    await expect(page.locator('.guest-message.assistant').last()).toContainText(`Задача ${n}`);
  }
  expect(sent.at(-1)?.history.filter(m => m.role === 'user').map(m => m.text)).toEqual(['Задача 2', 'Задача 3', 'Задача 4']);
  expect(sent.at(-1)?.history).toHaveLength(6);
  await expect(page.getByRole('link',{name:'Найти преподавателя'})).toHaveCount(0);
  await page.getByRole('button',{name:'Не понял',exact:true}).click();
  await expect(page.getByRole('link',{name:'Найти преподавателя'})).toHaveAttribute('href',/subject=/);
  await page.getByRole('button',{name:'Продолжить без преподавателя'}).click();
  await expect(page.getByRole('link',{name:'Найти преподавателя'})).toHaveCount(0);
  await expect(page.locator('a[href*="example.invalid"]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.guest-message.assistant').last()).toContainText('Задача 5');
  expect(sent).toHaveLength(6);
});

test('Поле и отправка выровнены, история не сжимает чат и не теряет черновик', async ({ page }) => {
  test.skip(Boolean(apiOrigin), 'Изолированное демо');
  await page.goto('/assistant/');
  const box = page.getByRole('textbox', { name: 'Сообщение помощнику' });
  const button = page.getByRole('button', { name: 'Отправить сообщение' });
  await expect(button).toBeHidden();
  await box.fill('Объясни по шагам');
  await box.press('Shift+Enter');
  await box.press('2');
  await expect(box).toHaveValue('Объясни по шагам\n2');
  const round = (await button.boundingBox())!;
  const field = (await box.boundingBox())!;
  expect(round.width).toBe(round.height);
  expect(round.width).toBeGreaterThanOrEqual(44);
  expect(Math.abs(round.y + round.height - field.y - field.height)).toBeLessThan(2);
  const panel = await openHistory(page);
  await expect(box).toBeHidden();
  await expect(button).toBeHidden();
  await expect(panel.getByRole('heading', { name: 'История чатов' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: /^История/ })).toBeFocused();
  await expect(box).toHaveValue('Объясни по шагам\n2');
  await box.press('Enter');
  await expect(page.locator('.guest-message.assistant p')).not.toBeEmpty();
  await expect(page.getByRole('button', { name: 'История', exact: true })).toBeVisible();
  const outgoing = page.locator('.guest-message.user').last();
  await expect(outgoing).toHaveText('Объясни по шагам\n2');
  await expect(outgoing).toHaveCSS('justify-self', 'end');
  await expect(outgoing).toHaveCSS('background-image', 'none');
  await expect(outgoing).toHaveCSS('backdrop-filter', 'none');
  await expect(outgoing).toHaveCSS('background-color','rgb(36, 36, 40)');
  await expect(outgoing).toHaveCSS('color', 'rgb(255, 255, 255)');
  const incoming=page.locator('.guest-message.assistant').last();
  await expect(incoming).toHaveCSS('justify-self', 'start');
  await expect(incoming).toHaveCSS('background-image','none');
  await expect(incoming).toHaveCSS('backdrop-filter','none');
  await expect(incoming).toHaveCSS('background-color','rgb(244, 244, 244)');
  const incomingFace=await incoming.evaluate(el=>getComputedStyle(el).backgroundColor);
  await expect(outgoing).not.toHaveCSS('background-color', incomingFace);
  await expect(page.locator('.guest-message.assistant img')).toHaveAttribute('src', /toprepet-mark\.svg$/);
  await expect(page.locator('.guest-assistant')).not.toContainText('Помощник · демо');
});

test('На узком экране шапка использует фирменный знак и отмечает текущий раздел', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/assistant/');
  const header = page.locator('.trh-public-nav > .hdr');
  const brand = header.locator('.logo-mark');
  await expect(brand).toHaveAttribute('src', /toprepet-mark\.svg$/);
  await expect(brand).toHaveCSS('border-radius', '50%');
  await expect(header).toHaveCSS('backdrop-filter','none');
  await expect(header).toHaveCSS('background-image','none');
  await expect(header).toHaveCSS('background-color','rgb(255, 255, 255)');
  await header.getByRole('button', { name: 'Открыть меню' }).click();
  const menu = page.getByRole('dialog', { name: 'Меню сайта' });
  await expect(menu.getByRole('link', { name: 'ИИ-помощник' })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(header.getByRole('button', { name: 'Открыть меню' })).toBeFocused();
});

for (const withHeader of [true, false]) {
  test('Гость: лимит не теряет вопрос и не предлагает немедленный повтор ' + (withHeader ? 'с Retry-After' : 'без времени сброса'), async ({ page }) => {
    test.skip(!apiOrigin, 'Локальная HTTP-сборка и имитация двух ответов.');
    await page.clock.install({ time: new Date('2030-03-05T11:00:00Z') });
    const text = 'Как сложить две дроби?';
    const sent: string[] = [];
    await page.route(apiOrigin + '/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/me')) return route.fulfill({ status: 401, json: {} });
      if (!path.endsWith('/assistant/guest/messages')) return route.fulfill({ json: [] });
      sent.push(route.request().postDataJSON().text);
      if (sent.length === 1) return route.fulfill({
        status: 429, headers: withHeader ? { 'retry-after': '120', 'access-control-expose-headers': 'Retry-After' } : {},
        json: { code: 'throttled', message: 'Лимит.' },
      });
      return route.fulfill({ json: { text: 'Приведите к общему знаменателю.', source: 'gigachat', subjectCatalogUrl: null } });
    });
    await page.goto('/assistant/');
    await ask(page, text);
    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    const hint = withHeader ? /после .+ по вашему времени/ : /не указал время сброса/;
    await expect(page.getByRole('alert')).toContainText(hint);
    await expect(retry).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(hint);
    await expect(page.getByRole('log')).toContainText(text);
    await expect(retry).toHaveCount(0);
    await page.getByRole('button', { name: 'Новый чат' }).click();
    const field = page.getByRole('textbox', { name: 'Сообщение помощнику' });
    await field.fill('Другой вопрос');
    await field.press('Enter');
    await expect(page.getByRole('button', { name: 'Отправить сообщение' })).toBeDisabled();
    const history = await openHistory(page);
    await history.getByRole('button', { name: text, exact: true }).click();
    await expect(retry).toHaveCount(0);
    await page.clock.fastForward((withHeader ? 120 : 60) * 1000 + 1);
    await expect(retry).toBeEnabled();
    expect(sent).toEqual([text]); // Unlock never automatically spends another request.
    await retry.click();
    await expect(page.getByRole('log')).toContainText('Приведите к общему знаменателю.');
    await expect(page.locator('.guest-message.user')).toHaveCount(1);
    expect(sent).toEqual([text, text]);
  });
}

test('Гость: сохранённая сложная тема не переносит сообщения и только подставляет черновик', async({page})=>{
  test.skip(Boolean(apiOrigin),'Изолированное демо браузера');
  await page.goto('/assistant');
  const shelf=page.locator('.as-topics');
  await shelf.locator('summary').click();
  await shelf.getByRole('textbox',{name:'Название темы'}).fill('Деление дробей');
  await shelf.getByRole('button',{name:'Сохранить тему'}).click();
  await expect(shelf.getByRole('button',{name:'Деление дробей',exact:true})).toBeVisible();
  await page.reload();await shelf.locator('summary').click();
  await shelf.getByRole('button',{name:'Деление дробей',exact:true}).click();
  await expect(page.locator('.guest-compose textarea')).toHaveValue('Деление дробей');
  await expect(page.locator('.guest-message')).toHaveCount(0);
  const raw=await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-guest-topic-labels-v1')??'[]'));
  expect(raw).toEqual([{id:expect.any(String),title:'Деление дробей'}]);
  await shelf.getByRole('button',{name:'Удалить тему: Деление дробей',exact:true}).click();await expect(shelf.getByRole('button',{name:'Деление дробей',exact:true})).toHaveCount(0);
});
