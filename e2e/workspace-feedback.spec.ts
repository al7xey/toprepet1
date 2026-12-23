import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
test.beforeEach(async ({ baseURL, page }) => {
  test.skip(!loopback.test(baseURL ?? '') || !loopback.test(api ?? ''), 'Только локальный Django и тестовые аккаунты');
  await page.context().route('**/*', route => [baseURL,api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
});
async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.WORKSPACE_FEEDBACK_CAPTURE) await page.screenshot({path: info.outputPath(name + '.png')});
}

async function visibleActionCenter(target: import('@playwright/test').Locator) {
  // At CSS zoom 1.12, WebKit emits pre-zoom DOM rects but expects viewport coordinates
  // for hit testing. Playwright's browser-protocol box is in the viewport coordinate space.
  await expect(target).toBeInViewport({ ratio: 0.99 });
  const box = await target.boundingBox();
  if (!box) throw new Error('Видимая область элемента не найдена');
  const x = box.x + box.width/2; const y = box.y + box.height/2;
  const visibility = await target.evaluate((el, {x,y,top,bottom}) => ({
    center: el.contains(document.elementFromPoint(x,y)),
    upperEdge: el.contains(document.elementFromPoint(x,top)),
    lowerEdge: el.contains(document.elementFromPoint(x,bottom)),
  }), {x,y,top:box.y+2,bottom:box.y+box.height-2});
  expect(visibility).toEqual({center:true,upperEdge:true,lowerEdge:true});
  return {x,y};
}

async function expectVisibleKeyboardFocus(target: import('@playwright/test').Locator) {
  await expect(target).toBeFocused();
  await visibleActionCenter(target);
  expect(await target.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid')).toBe(true);
  const outline = await target.evaluate(el => {
    const style = getComputedStyle(el);
    return { width: parseFloat(style.outlineWidth), color: style.outlineColor, offset: parseFloat(style.outlineOffset) };
  });
  // Chromium floors painted borders and outlines to device pixels under zoom.
  // Use 3 CSS px in the design for legibility and require at least 2 CSS px after that quantization.
  expect(outline.width).toBeGreaterThanOrEqual(2);
  expect(outline.color).not.toBe('rgba(0, 0, 0, 0)');
  expect(outline.offset).toBeLessThan(0);
}

test('Срок ожидающей записи указывает точное время ответа, а не просит отложить его', async ({page},info) => {
  await login(page,'tutor');
  const data = page.waitForResponse(r => r.url() === api + '/lessons/l-2' && r.ok());
  await page.goto('/tutor/lessons/l-2');
  const lesson = await (await data).json();
  const note = page.locator('.trk-note').filter({hasText:'если не ответить вовремя'});
  await expect(note).toBeVisible();
  await capture(page,info,'deadline');
  await expect(note).toContainText('Ответьте до');
  await expect(note.locator('time')).toHaveAttribute('datetime',lesson.confirmBy);
  await expect(note).toContainText('МСК');
});

test('Шаги спора учитывают решение без ответа, а у открытого спора ответ остаётся текущим', async ({page},info) => {
  await login(page,'tutor');
  // Exercise all terminal combinations independently of which dispute was last created in the seed DB.
  let status = 'open'; let reply: string | null = null;
  await page.route(api + '/disputes/qa-state', route => route.fulfill({ json: {
    id:'qa-state',lessonId:'l-2',reason:'Вопрос по уроку',text:'Тестовый пример',status,createdAt:'2026-01-01T10:00:00Z',tutorReply:reply,
    resolution:status.startsWith('resolved') ? 'Решение принято.' : null,
  }}));
  await page.goto('/tutor/disputes/qa-state');
  const steps = page.locator('.trk-tracked-steps');
  await expect(steps.locator('[aria-current=step]')).toContainText('Репетитор отвечает');
  for (const outcome of ['resolved_refund','resolved_paid']) {
    status = outcome;
    await page.reload();
    await expect(steps).toBeVisible();
    await capture(page,info,outcome);
    await expect(steps.locator('[aria-current=step]')).toHaveCount(0);
    await expect(steps).toContainText('без ответа репетитора');
    await expect(page.getByRole('textbox',{name:'Ваш ответ'})).toHaveCount(0);
  }
  reply = 'Я ответил.'; status = 'tutor_replied';
  await page.reload();
  await expect(steps.locator('[aria-current=step]')).toContainText('Поддержка принимает решение');
});

test('Решённые споры: с клавиатуры видны и выбранная вкладка, и её фокус', async ({page},info) => {
  await login(page,'admin');
  await page.goto('/admin/disputes');
  await page.getByRole('tab',{name:/Открытые/}).press('ArrowRight');
  const tab = page.getByRole('tab',{name:'Решённые'});
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute('aria-selected','true');
  await capture(page,info,'selected-keyboard-tab');
  await expectVisibleKeyboardFocus(tab);
});

test('Клавиатура: фокус содержания анкеты виден после открытия длинной карточки', async ({page},info) => {
  test.skip((page.viewportSize()?.width ?? 0) <= 760, 'В сенсорном макете начальный фокус установлен на всю шторку');
  await login(page,'admin');
  await page.goto('/admin/profiles');
  // Existing lesson profiles may have interactive documents. Isolate the audited no-documents variant.
  await page.route(api + '/admin/profiles', async route => {
    const response = await route.fetch();
    const [item] = await response.json();
    await route.fulfill({response,json:[{...item, documents:[], email:'reviewer@example.invalid', profile:{...item.profile,name:'Тестовая анкета',headline:'Строка об опыте. '.repeat(60)}}]});
  },{times:1});
  await page.reload();
  await page.locator('.trk-admin-row').first().press('Enter');
  const summary = page.getByText('Содержание анкеты',{exact:true});
  await expect(summary).toBeFocused();
  await capture(page,info,'profile-focus');
  await expectVisibleKeyboardFocus(summary);
});

test('При обрыве отправки отклика черновик и кнопка повтора доступны рядом с ошибкой', async ({page,hasTouch},info) => {
  // Each browser/profile gets its own request. Browse and submit against real Django.
  const goal = `Практика разговорной речи: ${info.project.name}, повтор ${info.repeatEachIndex}, попытка ${info.retry}.`;
  await login(page,'student');
  await page.goto('/me/requests/new');
  const make = await page.context().request.post(api + '/requests', {
    headers: { Origin: new URL(page.url()).origin },
    data:{subject:'Английский язык', subjects:['Английский язык'], goal, level:'6 класс', schedule:[], description:'Помогите с практикой английского языка.', budgetMax:null},
  });
  expect(make.status(), await make.text()).toBe(201);
  const requestId = (await make.json()).id as string;
  await page.context().clearCookies();
  await login(page,'tutor');
  await page.goto('/tutor/requests/' + requestId);
  const dialog = page.getByRole('dialog',{name:'Отклик на заявку'});
  const text = dialog.getByRole('textbox',{name:'Сообщение ученику'});
  await text.fill('Обсудим ваш план занятий на первой встрече.');
  let count = 0;
  const responseUrl = api + '/requests/' + requestId + '/responses';
  await page.route(responseUrl,route => {
    if (route.request().method() !== 'POST') return route.continue();
    count++;
    return count === 1 ? route.abort('failed') : route.continue();
  });
  await dialog.getByRole('button',{name:'Отправить',exact:true}).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toBeVisible();
  await capture(page,info,'response-retry');
  await expect(alert).toContainText('отправку отклика');
  await expect(text).toHaveValue('Обсудим ваш план занятий на первой встрече.');
  const retry = dialog.getByRole('button',{name:'Повторить отправку'});
  const center = await visibleActionCenter(retry);
  const saved = page.waitForResponse(r => r.url() === responseUrl && r.request().method() === 'POST');
  if (hasTouch) await page.touchscreen.tap(center.x, center.y);
  else await page.mouse.click(center.x, center.y);
  expect((await saved).status()).toBe(201);
  await expect(dialog).toHaveCount(0);
  expect(count).toBe(2);
});
