import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('гостевая заявка: одна форма, сгруппированные поля, стабильный заголовок', async ({ page }) => {
  await page.goto('/me/requests/new');
  const wizard = page.locator('.p-request-wizard');
  const heading = page.getByRole('heading', { level: 1 });
  const back = wizard.getByRole('link', { name: 'На главную' });
  await expect(back).toHaveAttribute('href', '/');
  await expect(wizard.getByRole('group',{name:'Данные заявки'})).toBeVisible();
  const initialX = (await heading.boundingBox())!.x;
  await expect(page.getByRole('button', { name: 'Все', exact: true })).toBeVisible();
  for (const name of ['Математика', '5–9 класс', 'Домашние задания']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('button',{name:'Выходные',exact:true})).toBeVisible();
  expect((await heading.boundingBox())!.x).toBeCloseTo(initialX);
  const cards = wizard.locator('.p-request-step .trk-card');
  const first = (await cards.nth(1).boundingBox())!;
  const second = (await cards.nth(2).boundingBox())!;
  if ((await wizard.boundingBox())!.width >= 720) expect(first.y).toBeCloseTo(second.y);
  else {
    // The compact form is one glass surface, intentionally joined at its
    // section boundaries (no gap). A visible divider must still distinguish
    // adjacent fields, and their actual layout boxes may not overlap.
    expect(second.y + 0.5).toBeGreaterThanOrEqual(first.y + first.height);
    const divider = await cards.nth(2).evaluate(el => {
      const css = getComputedStyle(el);
      return {style: css.borderTopStyle, width: parseFloat(css.borderTopWidth), color: css.borderTopColor};
    });
    expect(divider.style).toBe('solid');
    expect(divider.width).toBeGreaterThanOrEqual(1);
    expect(divider.color).not.toMatch(/transparent|rgba\([^)]*,\s*0(?:\.0+)?\)$/);
    await expect(cards.nth(2)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(wizard.locator('.p-request-step')).toHaveCSS('background-image', /linear-gradient/);
  }
  const hint = wizard.getByText('Правый край — без лимита. Точный предел — в поле.', { exact: true });
  await expect(hint).toBeVisible();
  const upper = page.getByRole('spinbutton', { name: 'До, ₽', exact: true });
  await expect(upper).toHaveValue('');
  await expect(upper).toHaveAttribute('placeholder', 'Без лимита');
  await upper.fill('9500');
  await upper.blur();
  await expect(upper).toHaveValue('9500');
  await upper.fill('10000');
  await upper.blur();
  await expect(upper).toHaveValue('10000');
  const slider=page.getByRole('slider',{name:'Бюджет до'});
  await slider.press('ArrowLeft');
  await slider.press('End');
  await expect(upper).toHaveValue('');
  await expect(page.getByRole('slider', { name: 'Бюджет до' })).toHaveAttribute('aria-valuetext', 'Без лимита');
  await expect(hint).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('заявка ученика: цена за урок, читаемые времена и принятие без брони', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Используются две отклика из демо');
  await login(page, 'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
    const replies=state.responses.filter((row:{requestId:string})=>row.requestId==='r-1');
    replies[0].durationMin=45;
    delete replies[1].durationMin;
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/me/requests/r-1');
  const layout = page.locator('.p-request-detail');
  const replies = page.getByRole('region', { name: 'Отклики' });
  const context = page.getByRole('region', { name: 'Ваша заявка' });
  await expect(context.getByText('Ольга', { exact:true })).toHaveCount(0);
  await expect(context).toContainText('Математика');
  const accept = page.getByRole('button', { name: 'Принять и написать' }).first();
  const first = replies.getByRole('article').first();
  const time = first.locator('.p-response-time').first();
  await expect(accept).toBeVisible();
  await expect(first.locator('.p-response-price')).toHaveText(/1\s500\s₽за 45 мин · 2\s000\s₽\/ч/);
  await expect(replies.getByRole('article').nth(1).getByText('длительность не указана',{exact:true})).toBeVisible();
  await expect(time).toBeVisible();
  await expect(first.locator('.p-response-slots a')).toHaveCount(0);
  const actions = first.locator('.p-response-actions');
  // At normal text size each real action label fits without a second line.
  for (const control of await actions.locator('.btn').all()) {
    const lines = await control.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].filter(r => r.height > 0).map(r => r.y)).size;
    });
    expect(lines).toBe(1);
  }
  const actionWidth = (await actions.boundingBox())!.width;
  if (actionWidth >= 265) {
    const profile = first.getByRole('link', { name: 'Анкета', exact: true });
    expect((await accept.boundingBox())!.y).toBeCloseTo((await profile.boundingBox())!.y);
  }
  const a = (await replies.boundingBox())!, b = (await context.boundingBox())!;
  if ((await layout.boundingBox())!.width >= 770) expect(b.x).toBeGreaterThan(a.x + a.width);
  else expect(b.y).toBeGreaterThan(a.y + a.height);
  const when = (await time.textContent())!;
  await expectNoHorizontalScroll(page);
  await accept.click();
  await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toBeVisible();
  await page.goto('/me/requests/r-1');
  await expect(first.getByText('Отклик принят', { exact: true })).toBeVisible();
  await expect(first.getByRole('link', { name: when, exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('ошибка принятия видна перед действиями, а недоступная заявка даёт путь назад', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Меняется только локальный демо-ответ');
  await login(page, 'student');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    state.responses[0].tutorId = 'nonexistent-preview-tutor';
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/me/requests/r-1');
  const first = page.getByRole('article').first();
  const accept = first.getByRole('button', { name: 'Принять и написать' });
  await accept.press('Enter');
  const error = first.locator('.p-response-error');
  await expect(error.getByRole('alert')).toBeInViewport();
  await expect(error).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(accept).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.goto('/me/requests/nonexistent-preview-request');
  const notice = page.getByRole('alert');
  await expect(notice.getByRole('heading', { name: 'Заявка недоступна', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(notice.getByText('Заявка не найдена', { exact: true })).toHaveCount(0);
  await expect(page.locator('main a[href="/me/requests"]')).toHaveCount(1);
  await expect(notice.getByRole('link', { name: 'К моим заявкам' })).toHaveAttribute('href', '/me/requests');
  await expectNoHorizontalScroll(page);
});

test('пустые активные заявки оставляют один вход в форму, закрытые не теряют действие', async ({ page, baseURL }) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Только изолированный демостенд');
  await login(page, 'student');
  await page.goto('/me/requests');
  const create = page.locator('main a[href="/me/requests/new"]:visible');
  await expect(create).toHaveCount(1);
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const store = JSON.parse(localStorage.getItem(key)!);
    store.requests = store.requests.filter((r: {studentId: string}) => r.studentId !== store.sessionUserId);
    localStorage.setItem(key, JSON.stringify(store));
  });
  await page.reload();
  await expect(page.getByText('Текущих заявок нет')).toBeVisible();
  await expect(create).toHaveCount(1);
  await expect(create).toHaveAccessibleName('Создать заявку');
  await page.getByRole('tab', { name: 'Закрытые' }).click();
  await expect(create).toHaveCount(1);
  await expect(create).toHaveAccessibleName('Новая заявка');
  await create.click();
  await expect(page.getByRole('heading', { name: 'Создать заявку' })).toBeVisible();
});


test('другой предмет отделён, выбор единственный, введённое остаётся в черновике', async ({ page }) => {
  await page.goto('/me/requests/new');
  const customButton = page.getByRole('button', { name: 'Другой предмет', exact: true });
  const math = page.getByRole('button', { name: 'Математика', exact: true });
  const customField = page.getByRole('textbox', { name: 'Какой предмет' });
  await expect(customButton).toBeVisible({ timeout: 20_000 });
  await expect(customButton.locator('svg,.i')).toHaveCount(0);
  const size = (await customButton.boundingBox())!;
  expect(size.height).toBeGreaterThanOrEqual(44);
  expect(size.width / size.height).toBeLessThan(3.75);
  await expect(customButton).toHaveCSS('font-size', '14px');
  expect((await customButton.boundingBox())!.y).toBeGreaterThan((await math.boundingBox())!.y + (await math.boundingBox())!.height);
  await expect(customField).toHaveCount(0);
  await customButton.focus();
  await customButton.press('Enter');
  await expect(customButton).toHaveAttribute('aria-pressed', 'true');
  await customField.fill('Шахматы');
  await math.click();
  await expect(customField).toHaveCount(0);
  await expect(customButton).toHaveAttribute('aria-pressed','false');
  await expect(math).toHaveAttribute('aria-pressed','true');
  await customButton.press('Space');
  await expect(customButton).toHaveAttribute('aria-pressed','true');
  await expect(math).toHaveAttribute('aria-pressed','false');
  await expect(customField).toHaveValue('Шахматы');
  await page.getByRole('button', { name: 'Взрослый', exact: true }).click();
  await page.getByRole('button', { name: 'Разговорная практика', exact: true }).click();
  await page.getByLabel('Описание задачи').fill('Индивидуальные занятия шахматами.');
  await page.reload();
  await expect(customField).toHaveValue('Шахматы');
  await expect(customButton).toHaveAttribute('aria-pressed','true');
  await expect(math).toHaveAttribute('aria-pressed','false');
});
