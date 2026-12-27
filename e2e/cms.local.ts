import { test, expect, type Page } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const origin = 'http://127.0.0.1:4568';
const email = 'editor@example.invalid';
const admin = { id: '00000000-0000-4000-8000-000000000001', email, role: 'authenticated', aud: 'authenticated' };
const title = 'Разбираемся с пропорциями';
const body = 'Показываем, как найти неизвестную величину.';
const now = '2026-03-10T12:00:00Z';

// Only the isolated Vite bundle can address this in-memory fixture. Every mutation
// is local to the test; no user session is pre-set and the normal role check runs.
async function installCms(page: Page) {
  const calls: string[] = [];
  const blocked: string[] = [];
  const categories: {id:string;name:string;slug:string;parent_id:string|null;sort_order:number}[] = [{ id: 'math', name: 'Математика', slug: 'math', parent_id: null, sort_order: 0 }];
  const articles: Record<string, unknown>[] = [];
  let savedRecommendations: { recommended_article_id: string; sort_order: number }[] = [];
  const state = { pendingMedia:null as Promise<void>|null, failAuthProbe:false, failLogout:false, conflictSave:false, failReadRecommendations: false, failCategories: false, pendingCategoryCreate: null as Promise<void> | null, allowed: false, failLoad: false, failSave: false, failRecommendations: false, failInsert: false, pendingLoad: null as Promise<void> | null, pendingSave: null as Promise<void> | null };
  await page.context().route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const reject = () => { blocked.push(method + ' ' + path); return route.abort(); };
    if (url.origin !== origin) return reject();
    if (!path.startsWith('/__cms/')) {
      if (method === 'GET' && /^(?:\/blog\/admin(?:\/|$)|\/assets\/|\/images\/|\/fonts\/|\/favicon|\/icons\/)/.test(path)) {
        return route.continue();
      }
      return reject();
    }
    const key = method + ' ' + path.slice('/__cms'.length);
    calls.push(key);
    const send = (json: unknown, status = 200) => route.fulfill({ json, status });
    if (key === 'POST /auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      if (req.postDataJSON().email !== email) return send({ message: 'Unknown fixture account' }, 400);
      return send({ access_token: 'fixture-session', refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, user: admin });
    }
    if (req.headers().authorization !== 'Bearer fixture-session') return send({ message: 'No fixture session' }, 401);
    if (key === 'GET /auth/v1/user') return send(admin);
    if (key === 'POST /auth/v1/logout') return state.failLogout?send({message:'Временная ошибка'},503):route.fulfill({ status: 204 });
    if (key === 'POST /rest/v1/rpc/is_blog_admin') return state.failAuthProbe?send({message:'Проверка временно недоступна'},503):send(state.allowed);
    if (!state.allowed) return reject();
    if(key.startsWith('POST /storage/v1/object/article-images/')){if(state.pendingMedia)await state.pendingMedia;return send({Key:'article-images/fixture.webp'},200)}
    if(key==='POST /rest/v1/media')return send({id:'00000000-0000-4000-8000-000000000022'},201)
    if(key.startsWith('GET /storage/v1/object/public/article-images/'))return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0i0AAAAASUVORK5CYII=','base64')});
    switch (key) {
      case 'GET /rest/v1/categories': return state.failCategories ? send({ message: 'Временно недоступны рубрики' }, 400) : send(categories);
      case 'POST /rest/v1/categories':
        if (state.pendingCategoryCreate) await state.pendingCategoryCreate;
        categories.push({ ...req.postDataJSON(), id: 'new-category', sort_order: 1 });
        return send(null, 201);
      case 'GET /rest/v1/articles':
        if (state.pendingLoad) await state.pendingLoad;
        if (state.failLoad) return send({ message: 'Список временно недоступен' }, 400);
        if (url.searchParams.get('id') === 'eq.local-draft') return send(articles.find(a => a.id === 'local-draft'));
        return send(url.searchParams.get('status') === 'eq.published' ? articles.filter(a => a.status === 'published') : articles);
      case 'GET /rest/v1/media': return send({storage_path:'articles/fixture/old.webp'});
      case 'DELETE /storage/v1/object/article-images':
      case 'DELETE /rest/v1/media': return send([]);
      case 'POST /rest/v1/articles':
        if (state.conflictSave) return send({code:'23505',message:'duplicate key value violates unique constraint articles_slug_key'},409);
        if (state.failSave) return send({ message: 'Публикация временно недоступна' }, 400);
        if (state.pendingSave) await state.pendingSave;
        articles.push({ ...req.postDataJSON(), id: 'local-draft', updated_at: now });
        return send({ id: 'local-draft' }, 201);
      case 'PATCH /rest/v1/articles': {
        const article = articles.find(a => a.id === 'local-draft');
        if (url.searchParams.get('id') !== 'eq.local-draft' || !article) return reject();
        Object.assign(article, req.postDataJSON());
        return send({ id: 'local-draft' });
      }
      case 'POST /rest/v1/article_recommendations':
        if (state.failInsert) return send({ message: 'Временно недоступно' }, 400);
        savedRecommendations = req.postDataJSON();
        return send(null, 201);
      case 'GET /rest/v1/article_recommendations':
      case 'DELETE /rest/v1/article_recommendations':
        if (method === 'DELETE' && state.failRecommendations) return send({ message: 'Временно недоступно' }, 400);
        if (url.searchParams.get('article_id') !== 'eq.local-draft') return reject();
        if (method === 'GET' && state.failReadRecommendations) return send({ message: 'Временно недоступно' }, 400);
        if (method === 'DELETE') savedRecommendations = [];
        return send(savedRecommendations);
      default: return reject();
    }
  });
  return { calls, blocked, state, categories, articles, setRecommendations:(value:typeof savedRecommendations)=>{savedRecommendations=value} };
}

async function signIn(page: Page) {
  await page.getByLabel('Электронная почта').fill(email);
  await page.getByLabel('Пароль').fill('local-test-only');
  await page.getByRole('button', { name: 'Войти' }).click();
}

async function layout(page: Page, step: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expectNoHorizontalScroll(page);
  const clipped = await page.locator('main :is(h1,h2,button,a):visible').evaluateAll(elements =>
    elements.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.textContent?.slice(0, 60)));
  expect(clipped, step).toEqual([]);
  // Playwright's boxes use the same viewport coordinates as pointer actions.
  // WebKit's DOMRect under root CSS zoom is not in those coordinates.
  const targets = await page.locator('main :is(input, select, button):visible, header :is(a,button):visible').all();
  await Promise.all(targets.map(async target => {
    const box = await target.boundingBox();
    expect(box, step).not.toBeNull();
    expect(Math.min(box!.width, box!.height), step).toBeGreaterThanOrEqual(44);
  }));
  if (process.env.CMS_CAPTURE === '1') {
    await page.screenshot({ path: test.info().outputPath(step + '.png'), fullPage: true });
  }
}

for (const width of [320, 390, 768, 1024, 1440]) test.describe('CMS ' + width, () => {
  test.use({ viewport: { width, height: width === 320 ? 568 : 900 }, isMobile: width < 500, hasTouch: width < 500 });
  async function newArticle(page: Page, withRecommendation = false) {
    const cms = await installCms(page);
    cms.state.allowed = true;
    if (withRecommendation) cms.articles.push({ id: 'existing', title: 'Другой материал', status: 'published' });
    await page.goto('/blog/admin/login/');
    await signIn(page);
    await page.getByRole('link', { name: 'Новая статья' }).click();
    await page.getByLabel('Заголовок', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: 'Рубрика', exact: true }).selectOption('math');
    const editor = page.locator('.ProseMirror[contenteditable=true]');
    await editor.fill(body);
    const publish = page.getByRole('button', { name: 'Опубликовать' });
    return { cms, editor, publish };
  }
  test('список статей восстанавливается без перезагрузки, предпросмотр не показывает исправленную ошибку', async ({ page }) => {
    const cms = await installCms(page);
    cms.state.allowed = true;
    await page.goto('/blog/admin/login/');
    await signIn(page);
    await expect(page.getByRole('heading', {name:'Обзор'})).toBeVisible();
    cms.state.failLoad = true;
    await page.getByRole('link', {name:'Статьи',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('временно недоступен');
    cms.state.failLoad = false;
    await page.getByRole('button', {name:'Повторить загрузку'}).press('Enter');
    await expect(page.getByRole('heading', {name:'Статьи',exact:true})).toBeFocused();
    await expect(page.getByText('Статей пока нет.',{exact:true})).toBeVisible();
    await page.getByRole('link', {name:'Новая статья'}).click();
    // The rich editor's lazy fallback can move the lower buttons while mounting.
    // Wait for the settled form because this case targets validation, not editor load.
    await expect(page.getByRole('textbox', { name: 'Текст статьи' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Рубрика', exact: true }).locator('option[value="math"]')).toHaveCount(1);
    await page.getByRole('button', {name:'Сохранить',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('Укажите заголовок и рубрику');
    await page.getByLabel('Заголовок',{exact:true}).fill(title);
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('combobox', {name:'Рубрика',exact:true}).selectOption('math');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button',{name:'Предпросмотр'}).click();
    await expect(page.locator('.blog-article h1')).toHaveText(title);
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({path:test.info().outputPath('corrected-preview.png')});
    expect(cms.calls.filter(call => call === 'POST /rest/v1/articles')).toHaveLength(0);
    expect(cms.blocked).toEqual([]);
  });
  test('сбой чтения рекомендаций не позволяет затереть выбор редактора', async ({ page }) => {
    const { cms, editor } = await newArticle(page, true);
    const choice = page.getByRole('combobox', { name: 'Статья 1', exact: true });
    const save = page.getByRole('button', { name: 'Сохранить', exact: true });
    await choice.selectOption('existing');
    await save.press('Enter');
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    await expect(choice).toHaveValue('existing');
    cms.state.failReadRecommendations = true;
    await page.reload();
    const retry = page.getByRole('button', { name: 'Повторить загрузку' });
    await expect(retry).toBeVisible();
    expect(cms.calls.filter(call => call === 'DELETE /rest/v1/article_recommendations')).toHaveLength(1);
    await expect(page.getByRole('alert')).toContainText('рекомендации');
    await expect(save).toHaveCount(0);
    await expect(retry).toBeInViewport({ ratio: 1 });
    await layout(page, 'safe-retry');
    await retry.focus();
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({ path: test.info().outputPath('after.png') });
    cms.state.failReadRecommendations = false;
    await retry.press('Enter');
    await expect(choice).toHaveValue('existing');
    await expect(editor).toContainText(body);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await save.press('Enter');
    await expect(page.getByRole('status')).toContainText('Черновик сохранён');
    const reopened = await page.context().newPage();
    await reopened.goto(page.url());
    await expect(reopened.getByRole('combobox', { name: 'Статья 1', exact: true })).toHaveValue('existing');
    await reopened.close();
    expect(cms.blocked).toEqual([]);
  });
  test('после сбоя рекомендаций повтор обновляет уже созданную статью', async ({ page }) => {
    const { cms, editor, publish } = await newArticle(page);
    cms.state.failRecommendations = true;
    await publish.click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Статья опубликована. Не удалось сохранить рекомендации. Нажмите «Обновить».');
    await expect(alert).toBeFocused();
    await expect(alert).toBeInViewport({ ratio: 1 });
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({ path: test.info().outputPath('partial.png') });
    expect(cms.articles).toHaveLength(1);
    await expect(editor).toContainText(body);
    await page.getByLabel('Заголовок', { exact: true }).fill(title + ' вместе');
    cms.state.failRecommendations = false;
    await page.getByRole('button', { name: /^(Опубликовать|Обновить)$/ }).press('Enter');
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(cms.calls.filter(call => call === 'POST /rest/v1/articles')).toHaveLength(1);
    expect(cms.calls.filter(call => call === 'PATCH /rest/v1/articles')).toHaveLength(1);
    expect(cms.articles).toHaveLength(1);
    await page.reload();
    await expect(page.getByLabel('Заголовок', { exact: true })).toHaveValue(title + ' вместе');
    await expect(editor).toContainText(body);
    expect(cms.blocked).toEqual([]);
  });
  test('после сбоя вставки рекомендаций выбор сохраняется до повтора', async ({ page }) => {
    const { cms, publish } = await newArticle(page, true);
    const choice = page.getByRole('combobox', { name: 'Статья 1', exact: true });
    await choice.selectOption('existing');
    cms.state.failInsert = true;
    await publish.click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(choice).toHaveValue('existing');
    cms.state.failInsert = false;
    await page.getByRole('button', { name: 'Обновить' }).click();
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    expect(cms.calls.filter(call => call === 'POST /rest/v1/article_recommendations')).toHaveLength(2);
    expect(cms.calls.filter(call => call === 'POST /rest/v1/articles')).toHaveLength(1);
    expect(cms.articles).toHaveLength(2);
    expect(cms.blocked).toEqual([]);
  });
  test('после сбоя рекомендаций перезагрузка открывает сохранённый черновик', async ({ page }) => {
    const { cms, editor } = await newArticle(page);
    cms.state.failRecommendations = true;
    const save = page.getByRole('button', { name: 'Сохранить', exact: true });
    await save.click();
    await expect(page.getByRole('alert')).toContainText('Черновик сохранён. Не удалось сохранить рекомендации.');
    await expect(page).toHaveURL(/[?]id=local-draft$/);
    await page.reload();
    await expect(editor).toContainText(body);
    await expect(page.getByLabel('Заголовок', { exact: true })).toHaveValue(title);
    cms.state.failRecommendations = false;
    await save.click();
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    expect(cms.calls.filter(call => call === 'POST /rest/v1/articles')).toHaveLength(1);
    expect(cms.calls.filter(call => call === 'PATCH /rest/v1/articles')).toHaveLength(1);
    expect(cms.articles).toHaveLength(1);
    expect(cms.articles[0]).toMatchObject({ title, status: 'draft' });
    expect(cms.blocked).toEqual([]);
  });
  test('ошибка публикации видна, текст остаётся, можно повторить', async ({ page }) => {
    const { cms, editor, publish } = await newArticle(page);
    cms.state.failSave = true;
    await publish.click();
    const error = page.getByRole('alert');
    await expect(error).toContainText('Публикация не подтверждена');
    await expect(error).toBeInViewport({ ratio: 1 });
    await expect(error).toBeFocused();
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({ path: test.info().outputPath('publish-failure.png') });
    expect(cms.articles).toHaveLength(0);
    await expect(editor).toContainText(body);
    cms.state.failSave = false;
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    await expect(editor).toContainText(body);
    expect(cms.articles).toHaveLength(1);
    expect(cms.calls.filter(call => call === 'POST /rest/v1/articles')).toHaveLength(2);
    expect(cms.blocked).toEqual([]);
  });
  test('предпросмотр: во время отправки повторная публикация не создаёт дубль', async ({ page }) => {
    const { cms, editor, publish } = await newArticle(page);
    await page.getByRole('button', { name: 'Предпросмотр' }).click();
    let release!: () => void;
    cms.state.pendingSave = new Promise<void>(resolve => { release = resolve; });
    try {
      await publish.click();
      await expect.poll(() => cms.calls.filter(call => call === 'POST /rest/v1/articles').length).toBe(1);
      await expect(publish).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Редактировать' })).toBeDisabled();
      // DOM click() не ждёт разблокировки кнопки, в отличие от Playwright click().
      await publish.evaluate(button => (button as HTMLButtonElement).click());
    } finally {
      release();
    }
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Обновить' })).toBeVisible();
    await expect(editor).toContainText(body);
    await expect(page.getByLabel('Заголовок', { exact: true })).toHaveValue(title);
    expect(cms.calls.filter(call => call === 'POST /rest/v1/articles')).toHaveLength(1);
    expect(cms.articles).toHaveLength(1);
    expect(cms.articles[0]).toMatchObject({ title, status: 'published', category_id: 'math' });
    expect(cms.blocked).toEqual([]);
  });
  test('гость, отказ, вход редактора, рубрика, черновик, предпросмотр, публикация в фикстуре и выход', async ({ page }) => {
    const cms = await installCms(page);
    await page.goto('/blog/admin/articles/');
    await expect(page.getByRole('heading', { name: 'Вход в админку' })).toBeVisible();
    await signIn(page);
    await expect(page.getByRole('alert')).toContainText('нет доступа');
    await layout(page, 'Вход');
    expect(cms.calls).toContain('POST /auth/v1/logout');
    expect(cms.calls.some(call => call.includes('/rest/v1/articles'))).toBe(false);
    cms.state.allowed = true;
    await signIn(page);
    await expect(page.locator('.blog-stats strong')).toHaveText(['0', '0', '0']);
    await layout(page, 'Обзор');
    await expect(page.getByRole('button', { name: 'Выйти' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('link', { name: 'Рубрики', exact: true }).click();
    await page.getByLabel('Название').fill('Пропорции');
    await page.getByLabel('Родительская рубрика').selectOption('math');
    await page.getByRole('button', { name: 'Создать рубрику' }).click();
    await expect(page.locator('.blog-admin-list')).toContainText('Пропорции');
    expect(cms.categories[1].parent_id).toBe('math');
    await layout(page, 'Рубрики');
    cms.state.failLoad = true;
    await page.getByRole('link', { name: 'Статьи', exact: true }).click();
    await expect(page.locator('.blog-error')).toContainText('временно недоступен');
    cms.state.failLoad = false;
    await page.reload();
    await page.getByRole('link', { name: 'Новая статья' }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Укажите заголовок и рубрику');
    await page.getByLabel('Заголовок', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: 'Рубрика', exact: true }).selectOption('new-category');
    await page.getByRole('button', { name: 'Опубликовать' }).click();
    await expect(page.getByRole('alert')).toContainText('Добавьте текст статьи');
    expect(cms.articles).toHaveLength(0);
    const editor = page.locator('.ProseMirror[contenteditable=true]');
    await editor.fill(body);
    await layout(page, 'Редактор');
    const toolbar = page.locator('.simple-editor-toolbar');
    await toolbar.evaluate(async toolbar => {
      // The focused editor schedules a caret reveal after input. Finish it
      // before measuring the requested scroll, rather than sampling mid-frame.
      (document.activeElement as HTMLElement | null)?.blur();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      toolbar.scrollIntoView({ block: 'start', behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    const [bar, header] = await Promise.all([toolbar.boundingBox(), page.locator('.blog-admin-header').boundingBox()]);
    expect(bar!.y - Math.max(0, header!.y + header!.height)).toBeGreaterThanOrEqual(-1);
    const bold = toolbar.getByRole('button', { name: 'Жирный', exact: true });
    const inactiveColor = await bold.evaluate(node => getComputedStyle(node).color);
    await bold.click();
    if (process.env.CMS_CAPTURE === '1') {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: test.info().outputPath('Выбранный формат.png') });
    }
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await expect(bold).not.toHaveCSS('color', inactiveColor);
    await expect(bold.locator('svg')).toHaveCSS('stroke', await bold.evaluate(node => getComputedStyle(node).color));
    await bold.click();
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Предпросмотр' }).click();
    await expect(page.locator('.article-body')).toContainText(body);
    await layout(page, 'Предпросмотр');
    await page.getByRole('button', { name: 'Редактировать' }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page).toHaveURL(/articles\/edit\/\?id=local-draft/);
    // Wait until the edit form fetched the inserted draft before opening it in a fresh tab.
    await expect(editor).toContainText(body);
    const draftUrl = page.url();
    const context = page.context();
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(draftUrl);
    // Headless WebKit 2215 crashes on plain HTML after pushState → reload → reload.
    // Test a real editor reload in the fresh tab, separate from the article-list reload.
    const checkDraft = async () => {
      await expect(reopened).toHaveURL(draftUrl);
      await expect(reopened.getByLabel('Заголовок', { exact: true })).toHaveValue(title);
      await expect(reopened.locator('.ProseMirror[contenteditable=true]')).toContainText(body);
    };
    await checkDraft();
    await reopened.reload();
    await checkDraft();
    await layout(reopened, 'Черновик');
    expect(cms.articles).toHaveLength(1);
    expect(cms.articles[0]).toMatchObject({ title, status: 'draft', category_id: 'new-category' });
    await reopened.getByRole('button', { name: 'Опубликовать' }).click();
    await expect(reopened.locator('.blog-notice')).toContainText('Опубликовано');
    expect(cms.articles[0].status).toBe('published');
    await reopened.getByRole('link', { name: 'Все статьи' }).click();
    await expect(reopened.locator('.blog-admin-list')).toContainText(title);
    await layout(reopened, 'Статьи');
    await reopened.getByRole('link', { name: 'Обзор' }).click();
    await expect(reopened.locator('.blog-stats strong')).toHaveText(['1', '1', '0']);
    await reopened.getByRole('button', { name: 'Выйти' }).click();
    await expect(reopened).toHaveURL(/\/blog\/admin\/login\//);
    await reopened.goto('/blog/admin/');
    await expect(reopened.getByRole('heading', { name: 'Вход в админку' })).toBeVisible();
    expect(cms.blocked).toEqual([]);
  });
});

for (const viewport of [{ width: 320, height: 480 }, { width: 768, height: 400 }]) {
  test.describe('Короткий экран CMS ' + viewport.width, () => {
    test.use({ viewport });

    test('команды таблицы можно нажать после ввода длинной статьи', async ({ page }) => {
      const fixture = await installCms(page);
      fixture.state.allowed = true;
      const capture = async (label: string) => {
        if (process.env.CMS_CAPTURE === '1') await page.screenshot({ path: test.info().outputPath(label + '.png'), animations: 'disabled' });
      };
      await page.goto('/blog/admin/login/');
      await expect(page.getByRole('heading', { name: 'Вход в админку' })).toBeVisible();
      await capture('Вход');
      await signIn(page);
      await expect(page.getByRole('heading', { name: 'Обзор' })).toBeVisible();
      await capture('Обзор');
      await page.getByRole('link', { name: 'Новая статья' }).click();
      const editor = page.getByRole('textbox', { name: 'Текст статьи' });
      await editor.fill(Array.from({ length: 22 }, (_, i) => 'Абзац ' + (i + 1) + '. Разберём примеры подробно.').join('\n'));
      const tableButton = page.getByRole('button', { name: 'Таблица', exact: true });
      await tableButton.click();
      await page.getByRole('button', { name: '2×2' }).click();
      const table = editor.locator('table');
      await table.locator('th').first().click();
      await tableButton.click();
      const commands = page.locator('[aria-label="Настройки таблицы"] .simple-editor-inline-row');
      await expect(commands.getByRole('button', { name: 'Добавить строку', exact: true })).toBeVisible();
      expect(await commands.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await expectNoHorizontalScroll(page);
      // A regular pointer click also proves the target is not hidden under a sticky header.
      const last = commands.getByRole('button', { name: 'Удалить таблицу', exact: true });
      await last.scrollIntoViewIfNeeded();
      await capture('Команды таблицы');
      await last.click();
      await expect(table).toHaveCount(0);
      expect(fixture.blocked).toEqual([]);
    });
  });
}

test.describe('Публичная таблица на узком экране', () => {
  test.use({ viewport: { width: 320, height: 480 } });

  test('из рубрики в статью: цифры читаются, прокручивается только таблица', async ({ page }) => {
    await page.context().route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto('/blog/');
    await page.getByRole('navigation', { name: 'Направления блога' }).getByRole('link', { name: 'Математика' }).click();
    await page.getByRole('heading', { name: 'Сравниваем большие числа' }).getByRole('link').click();
    const table = page.locator('.trk-blog-body-text table');
    const result = await table.evaluate(el => {
      const row = el.querySelector('td')!;
      el.scrollLeft = el.scrollWidth;
      return { cellHeight: row.getBoundingClientRect().height, scrollLeft: el.scrollLeft };
    });
    expect(result.cellHeight).toBeLessThan(72);
    expect(result.scrollLeft).toBeGreaterThan(0);
    await expectNoHorizontalScroll(page);
    await page.goto('/blog/articles/missing-fixture/');
    await expect(page.getByRole('heading', { name: 'Статья не найдена' })).toBeVisible();
    await page.getByRole('link', { name: 'В блог', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Блог', exact: true })).toBeVisible();
  });
});

test('обзор CMS: ошибка и повтор без ложных нулей, затем пустой список и активный пункт меню', async ({ page }) => {
  const fixture = await installCms(page);
  fixture.state.allowed = true;
  fixture.state.failLoad = true;
  let finishLoad!: () => void;
  fixture.state.pendingLoad = new Promise(resolve => { finishLoad = resolve; });
  await page.goto('/blog/admin/login/');
  await signIn(page);
  await expect(page.getByRole('status')).toHaveText('Загружаем статьи…');
  await expect(page.locator('.blog-stats')).toHaveCount(0);
  finishLoad();
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить данные');
  await expect(page.locator('.blog-stats')).toHaveCount(0);
  fixture.state.failLoad = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.locator('.blog-stats strong')).toHaveText(['0', '0', '0']);
  await expect(page.getByText('Статей пока нет.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Обзор', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Новая статья' }).click();
  await expect(page.getByRole('link', { name: 'Статьи', exact: true })).toHaveAttribute('aria-current', 'page');
});

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 400 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
  test.describe('Клавиатура редактора ' + viewport.width, () => {
    test.use({ viewport });
    test('панель изображения передаёт фокус полю, Escape возвращает его кнопке', async ({ page }) => {
      const fixture = await installCms(page);
      fixture.state.allowed = true;
      await page.goto('/blog/admin/login/');
      await signIn(page);
      await page.getByRole('link', { name: 'Новая статья' }).click();
      const image = page.getByRole('button', { name: 'Добавить изображение' });
      await image.press('Enter');
      const file = page.getByLabel('Изображение', { exact: true });
      await expect(file).toBeVisible();
      if (process.env.CMS_CAPTURE === '1') await page.screenshot({ path: test.info().outputPath('image-panel.png'), animations: 'disabled' });
      await expect(file).toBeFocused({ timeout: 2000 });
      await expect(file).toBeInViewport({ ratio: 1 });
      await expectNoHorizontalScroll(page);
      await page.keyboard.press('Escape');
      await expect(file).toHaveCount(0);
      await expect(image).toBeFocused();
      await image.press('Enter');
      await page.getByRole('button', { name: 'Отмена', exact: true }).click();
      await expect(image).toBeFocused();
      const table = page.getByRole('button', { name: 'Таблица', exact: true });
      await table.press('Enter');
      const size = page.getByRole('button', { name: '2×2' });
      await expect(size).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(table).toBeFocused();
      await expect(size).toHaveCount(0);
      expect(fixture.blocked).toEqual([]);
    });
  });
}

for (const width of [390,1440]) test.describe('CMS followup ' + width, () => {
  test.use({ viewport: { width, height: 900 }, isMobile: width === 390, hasTouch: width === 390 });
  test('рубрики: ошибка чтения с повтором, валидация и один запрос создания', async ({ page }) => {
    const cms = await installCms(page);
    cms.state.allowed = true;
    await page.goto('/blog/admin/login/');
    await signIn(page);
    await expect(page.getByRole('heading', { name:'Обзор' })).toBeVisible();
    cms.state.failCategories = true;
    await page.getByRole('link', {name:'Рубрики',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('рубрик');
    await expect(page.getByRole('button',{name:'Создать рубрику'})).toBeDisabled();
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({path:test.info().outputPath('categories-error.png'),fullPage:true});
    cms.state.failCategories = false;
    await page.getByRole('button',{name:'Повторить загрузку'}).click();
    await expect(page.locator('.blog-admin-list')).toContainText('Математика');
    const name=page.getByLabel('Название',{exact:true});
    const create=page.getByRole('button',{name:/Создать рубрику|Создаём рубрику/});
    await name.fill('   ');
    await expect(create).toBeDisabled();
    await name.fill('!!!');
    await expect(create).toBeDisabled();
    await name.fill('Новая рубрика');
    let release!:()=>void;
    cms.state.pendingCategoryCreate = new Promise<void>(resolve => { release = resolve; });
    await create.click();
    await expect(create).toBeDisabled();
    await expect.poll(()=>cms.calls.filter(c=>c==='POST /rest/v1/categories').length).toBe(1);
    release();
    await expect(page.locator('.blog-admin-list')).toContainText('Новая рубрика');
    await expect(name).toHaveValue('');
    await expect(create).toBeDisabled();
    await layout(page,'categories-recovered');
  });
  test('прямая ссылка редактирования без ID не создаёт новую статью; новая форма ждёт данные', async ({page}) => {
    const cms=await installCms(page);
    cms.state.allowed=true;
    await page.goto('/blog/admin/login/');
    await signIn(page);
    await expect(page.getByRole('heading',{name:'Обзор'})).toBeVisible();
    await page.goto('/blog/admin/articles/edit/');
    await expect(page.getByRole('heading',{name:'Статья не выбрана'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Опубликовать'})).toHaveCount(0);
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({path:test.info().outputPath('edit-missing-id.png'),fullPage:true});
    await page.getByRole('link',{name:'Все статьи'}).click();
    cms.state.failCategories=true;
    await page.getByRole('link',{name:'Новая статья'}).click();
    await expect(page.getByRole('alert')).toContainText('рубрик');
    await expect(page.getByRole('button',{name:'Опубликовать'})).toHaveCount(0);
    if (process.env.CMS_CAPTURE === '1') await page.screenshot({path:test.info().outputPath('new-load-error.png'),fullPage:true});
    cms.state.failCategories=false;
    await page.getByRole('button',{name:'Повторить загрузку'}).click();
    await expect(page.getByRole('textbox',{name:'Текст статьи'})).toBeVisible({timeout:30000});
    expect(cms.calls.filter(c=>c.startsWith('POST /rest/v1/articles'))).toHaveLength(0);
    await layout(page,'new-recovered');
  });
});

for (const width of [390,1440]) test.describe('CMS редакция ' + width, () => {
  test.use({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500});
  test('поиск, отбор и вложенность рубрик; предпросмотр и действия над публикацией', async ({page}) => {
    const cms = await installCms(page);
    cms.state.allowed = true;
    const cover = '/images/sky.webp';
    cms.articles.push({id:'local-draft',title:'Пропорции',slug:'ratio',status:'published',updated_at:now,
      category_id:'math',excerpt:'',content_json:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:body}]}]},
      cover_image_url:cover,cover_image_alt:'Схема пропорции'},
      {id:'draft-two',title:'Дроби',slug:'fraction',status:'draft',updated_at:now});
    cms.categories.push({id:'algebra',name:'Алгебра',slug:'algebra',parent_id:'math',sort_order:1});
    async function shot(step:string) {
      if(process.env.CMS_CAPTURE==='1') await page.screenshot({path:test.info().outputPath(step+'.png')});
    }
    await page.goto('/blog/admin/login/');
    await signIn(page);
    await page.getByRole('link',{name:'Статьи',exact:true}).click();
    await expect(page.getByRole('link',{name:/Пропорции/})).toBeVisible();
    await page.getByRole('searchbox',{name:'Найти статью'}).fill('РОПОР');
    await expect(page.getByRole('link',{name:/Дроби/})).toHaveCount(0);
    await page.getByLabel('Статус статьи').selectOption('draft');
    await expect(page.getByText('Статьи не найдены')).toBeVisible();
    await page.getByRole('button',{name:'Сбросить фильтры'}).click();
    await page.getByLabel('Статус статьи').selectOption('published');
    await expect(page.getByRole('link',{name:/Пропорции/})).toBeVisible();
    await expect(page.getByRole('link',{name:/Дроби/})).toHaveCount(0);
    await shot('list');
    await page.getByRole('link',{name:/Пропорции/}).click();
    await expect(page.getByLabel('Адрес статьи')).toHaveValue('ratio');
    await page.goBack();
    await expect(page.getByLabel('Статус статьи')).toHaveValue('published');
    await page.getByRole('link',{name:'Рубрики',exact:true}).click();
    await page.getByLabel('Название',{exact:true}).fill('Math');
    await expect(page.getByText('Рубрика с таким адресом уже есть.')).toBeVisible();
    await expect(page.getByRole('button',{name:'Создать рубрику'})).toBeDisabled();
    await expect(page.locator('.blog-admin-list')).toContainText('Математика / Алгебра');
    await shot('categories');
    expect(cms.calls.filter(c=>c==='POST /rest/v1/categories')).toHaveLength(0);
    await page.getByRole('link',{name:'Статьи',exact:true}).click();
    await page.getByRole('link',{name:/Пропорции/}).click();
    await page.getByLabel('Адрес статьи').fill('other-address');
    await expect(page.getByRole('link',{name:'Открыть статью'})).toHaveAttribute('href',/\/ratio\/$/);
    await page.getByRole('button',{name:'Снять с публикации'}).click();
    await expect(page.getByText('Перевести статью в черновики?')).toBeVisible();
    await page.getByRole('button',{name:'Отмена',exact:true}).click();
    await expect(page.getByRole('button',{name:'Снять с публикации'})).toBeVisible();
    await page.getByRole('button',{name:'Предпросмотр'}).click();
    await expect(page.locator('.blog-article .blog-lead')).toHaveText(body);
    await expect(page.getByAltText('Схема пропорции')).toHaveAttribute('src',cover);
    await expect.poll(()=>page.getByAltText('Схема пропорции').evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await shot('preview');
    await page.getByRole('button',{name:'Редактировать',exact:true}).click();
    await page.getByLabel('Адрес статьи').fill('!!!');
    await page.getByRole('button',{name:'Обновить',exact:true}).click();
    await expect(page.getByRole('alert')).toHaveText('Укажите адрес статьи буквами или цифрами.');
    await shot('validation');
    const picker=page.getByLabel('Выбрать изображение');
    await page.getByLabel('Описание изображения',{exact:true}).fill('');
    const fake={name:'illustration.gif',mimeType:'image/gif',buffer:Buffer.from('local fixture: non image')};
    await picker.setInputFiles(fake);
    const area=page.locator('section').filter({has:page.getByRole('heading',{name:'Обложка'})});
    await expect(area.getByRole('alert')).toHaveText('Опишите изображение');
    await expect(picker).toHaveValue('');
    await page.getByLabel('Описание изображения',{exact:true}).fill('Пример');
    await picker.setInputFiles(fake);
    await expect(area.getByRole('alert')).toContainText('формат');
    expect(cms.calls.filter(c=>c.includes('/storage/'))).toHaveLength(0);
    await picker.scrollIntoViewIfNeeded();
    await shot('cover-error');
    expect(cms.calls.filter(c=>c.startsWith('PATCH '))).toHaveLength(0);
    await expectNoHorizontalScroll(page);
  });
});
for (const width of [390,1440]) test.describe('Редакторский маршрут ' + width, () => {
  test.use({viewport:{width,height:844},hasTouch:width<500,isMobile:width<500});
  test('обзор, возврат к отбору и рубрика без потери текста', async ({page}) => {
    const cms = await installCms(page); cms.state.allowed = true;
    cms.articles.push({id:'local-draft',title:'Пропорции',slug:'ratio',status:'draft',updated_at:now,category_id:'algebra',excerpt:'Краткая памятка',content_json:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:body}]}]},cover_image_url:'/images/sky.webp',cover_image_alt:'Схема'},
      {id:'other',title:'Дроби',slug:'fractions',status:'published',updated_at:now});
    cms.categories.push({id:'algebra',name:'Алгебра',slug:'algebra',parent_id:'math',sort_order:1});
    async function shot(key:string) {
      await page.evaluate(()=>document.fonts.ready); await expectNoHorizontalScroll(page);
      if(process.env.CMS_PROOF) await page.screenshot({path:process.env.CMS_PROOF+'/'+width+'-'+key+'.png'});
    }
    await page.goto('/blog/admin/login/'); await signIn(page);
    await expect(page.getByRole('heading',{name:'Последние статьи'})).toBeVisible(); await shot('dashboard');
    await page.getByRole('link',{name:/Черновики.*1/}).click();
    await expect(page.getByLabel('Статус статьи')).toHaveValue('draft');
    await page.getByLabel('Найти статью').fill('роп');
    await expect(page.getByText('Найдено: 1 из 2')).toBeVisible(); await shot('list');
    await page.getByRole('link',{name:/Пропорции/}).click();
    await expect(page.getByLabel('Адрес статьи')).toHaveValue('ratio');
    await expect(page.getByRole('option',{name:'Математика / Алгебра'})).toHaveCount(1);
    await expect(page.locator('.blog-editor-status')).toHaveText('Черновик'); await shot('editor');
    await page.getByRole('link',{name:'Все статьи',exact:true}).click();
    await expect(page.getByLabel('Статус статьи')).toHaveValue('draft');
    await expect(page.getByLabel('Найти статью')).toHaveValue('роп'); await shot('list-return');
    await page.getByRole('link',{name:/Пропорции/}).click();
    await page.getByLabel('Заголовок',{exact:true}).fill('Пропорции: черновой текст');
    await page.getByText('Управление рубриками',{exact:true}).click();
    await expect(page.getByRole('link',{name:'Создать рубрику'})).toHaveAttribute('target','_blank');
    cms.categories.push({id:'geometry',name:'Геометрия',slug:'geometry',parent_id:'math',sort_order:2});
    await page.getByRole('button',{name:'Обновить рубрики'}).click();
    await expect(page.getByRole('option',{name:'Математика / Геометрия'})).toHaveCount(1);
    await expect(page.getByLabel('Заголовок',{exact:true})).toHaveValue('Пропорции: черновой текст');
    await expect(page.getByRole('combobox',{name:'Рубрика',exact:true})).toHaveValue('algebra');
    await page.getByRole('button',{name:'Предпросмотр'}).click();
    await expect(page.locator('.blog-article h1')).toBeFocused();
    await page.getByRole('button',{name:'Редактировать',exact:true}).click();
    await expect(page.getByRole('button',{name:'Предпросмотр'})).toBeFocused();
    await page.getByRole('button',{name:'Убрать обложку'}).click();
    await expect(page.getByAltText('Схема')).toHaveCount(0);
    await page.getByRole('link',{name:'Рубрики',exact:true}).click();
    await page.getByRole('button',{name:'Уйти без сохранения'}).click();
    await page.getByRole('searchbox',{name:'Найти рубрику'}).fill('алгеб');
    await expect(page.locator('.blog-admin-list')).not.toContainText('Геометрия');
    await page.getByRole('searchbox',{name:'Найти рубрику'}).fill('нет совпадений');
    await page.getByRole('button',{name:'Сбросить поиск'}).click();
    await page.getByRole('textbox',{name:'Название',exact:true}).fill('Новая рубрика'); await shot('categories');
    await page.getByRole('button',{name:'Создать рубрику'}).click();
    await expect(page.getByText('Создана рубрика: Новая рубрика')).toBeVisible();
    expect(cms.calls.filter(x=>x.startsWith('PATCH ')||x==='POST /rest/v1/articles'||x.includes('/storage/'))).toHaveLength(0);
    expect(cms.blocked).toEqual([]);
  });
});

for(const width of [320,390,1440]) test.describe('CMS новый аудит '+width,()=>{
  test.use({viewport:{width,height:width===320?568:width===390?844:900},hasTouch:width<500,isMobile:width<500});
  const isBefore=process.env.CMS_ADMIN3_BEFORE==='1';
  async function shot(page:Page,key:string){
    await page.evaluate(()=>document.fonts.ready);
    await expectNoHorizontalScroll(page);
    if(process.env.CMS_PROOF) await page.screenshot({path:process.env.CMS_PROOF+'/'+test.info().project.name+'-'+width+'-'+key+'.png'});
  }
  const fixture=(id:string,title:string,category_id:string)=>({id,title,slug:id,status:'draft',updated_at:now,category_id,excerpt:body,content_json:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:body}]}]},cover_image_url:'',cover_image_alt:'',seo_title:'',seo_description:''});
  test('рубрика, длинный список и возврат к расширенной выдаче',async({page})=>{
    const cms=await installCms(page);cms.state.allowed=true;
    cms.categories.push({id:'algebra',name:'Алгебра',slug:'algebra',parent_id:'math',sort_order:1});
    cms.articles.push(fixture('local-draft','Первый учебный черновик','algebra'),...Array.from({length:28},(_,i)=>fixture('article-'+i,'Материал '+(i+1),'algebra')),fixture('other','Геометрия','math'));
    await page.goto('/blog/admin/login/');await signIn(page);
    await page.getByRole('link',{name:'Статьи',exact:true}).click();
    await expect(page.getByRole('link',{name:/Первый учебный черновик/})).toBeVisible();
    if(isBefore){await expect(page.locator('.blog-edit-entry')).toHaveCount(30);await shot(page,'cms-long-list');return}
    await expect(page.locator('.blog-edit-entry')).toHaveCount(24);await page.getByLabel('Рубрика статьи').selectOption('algebra');
    await expect(page.getByText('Найдено: 29 из 30 · Показано: 24')).toBeVisible();
    await shot(page,'cms-long-list');await page.getByRole('button',{name:'Показать еще 5'}).click();
    await expect(page.locator('.blog-edit-entry')).toHaveCount(29);
    await page.getByRole('link',{name:/Первый учебный черновик/}).click();
    await expect(page.getByLabel('Заголовок',{exact:true})).toHaveValue('Первый учебный черновик');
    await page.getByRole('link',{name:'Все статьи',exact:true}).click();
    await expect(page.getByLabel('Рубрика статьи')).toHaveValue('algebra');await expect(page.locator('.blog-edit-entry')).toHaveCount(29);
    expect(cms.blocked).toEqual([]);
  });
  test('явное предупреждение при уходе из редактора и адрес статьи',async({page})=>{
    const cms=await installCms(page);cms.state.allowed=true;
    await page.goto('/blog/admin/login/');await signIn(page);await page.getByRole('link',{name:'Новая статья'}).click();
    await page.getByLabel('Заголовок',{exact:true}).fill('Новая учебная заметка');await page.getByLabel('Адрес статьи').fill('Local Notes');
    await page.getByRole('combobox',{name:'Рубрика',exact:true}).selectOption('math');
    await page.locator('.ProseMirror[contenteditable=true]').fill(body);
    if(!isBefore){await expect(page.getByText('Есть несохраненные изменения')).toBeVisible();await expect(page.getByText('Адрес: /blog/articles/local-notes/')).toBeVisible()}
    await page.getByLabel('Заголовок',{exact:true}).scrollIntoViewIfNeeded();await shot(page,'cms-editor');
    await page.getByRole('link',{name:'Все статьи',exact:true}).click();
    if(isBefore){await expect(page.getByRole('heading',{name:'Статьи',exact:true})).toBeVisible();await shot(page,'cms-leave');return}
    await expect(page.getByRole('dialog')).toBeVisible();await shot(page,'cms-leave');
    await page.getByRole('button',{name:'Продолжить редактирование'}).click();
    await expect(page.getByLabel('Заголовок',{exact:true})).toHaveValue('Новая учебная заметка');
    await expect(page.locator('.ProseMirror')).toHaveText(body);
    await page.getByRole('link',{name:'Все статьи',exact:true}).click();await page.getByRole('button',{name:'Уйти без сохранения'}).click();
    await expect(page.getByRole('heading',{name:'Статьи',exact:true})).toBeVisible();
    expect(cms.calls.filter(x=>x.startsWith('PATCH ')||x==='POST /rest/v1/articles')).toHaveLength(0);
  });
  test('недоступная рекомендация явно требует замены',async({page})=>{
    const cms=await installCms(page);cms.state.allowed=true;cms.articles.push(fixture('local-draft',title,'math'));
    cms.setRecommendations([{recommended_article_id:'missing',sort_order:0}]);
    await page.goto('/blog/admin/login/');await signIn(page);await page.getByRole('link',{name:'Статьи',exact:true}).click();
    await page.getByRole('link',{name:new RegExp(title)}).click();
    const choice=page.getByRole('combobox',{name:'Статья 1',exact:true});
    await expect(choice).toBeVisible();await choice.scrollIntoViewIfNeeded();await shot(page,'cms-recommendation');
    if(isBefore){await expect(choice).toHaveValue('');return}
    await expect(choice).toHaveValue('missing');await expect(choice.locator('option:checked')).toHaveText('Недоступная статья — замените');
    await page.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('недоступ');
    expect(cms.calls.filter(x=>x.startsWith('PATCH '))).toHaveLength(0);
    await choice.selectOption('');await page.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(page.getByText('Черновик сохранён.',{exact:true})).toBeVisible();
  });
  test('поиск публикации и возврат к прежнему запросу блога',async({page})=>{
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin&&route.request().method()==='GET'?route.continue():route.abort());
    await page.goto('/blog/');await expect(page.getByRole('heading',{name:'Сравниваем большие числа'})).toBeVisible();
    await page.getByRole('heading',{name:'Свежее'}).scrollIntoViewIfNeeded();await shot(page,'blog-search');
    if(isBefore)return;
    const search=page.getByRole('searchbox',{name:'Поиск статей'});
    await search.fill('неизвестный');await expect(page.getByText('Статьи не найдены',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Сбросить поиск'}).click();
    await search.fill('числа большие');await expect(page.getByText('Показано статей: 1 из 1')).toBeVisible();
    await page.getByRole('heading',{name:'Сравниваем большие числа'}).getByRole('link').click();
    await page.getByRole('link',{name:'К статьям'}).click();await expect(search).toHaveValue('числа большие');
    expect(new URL(page.url()).search).toBe('');await shot(page,'blog-return');
  });
});

for(const width of (process.env.J_WIDTH?[Number(process.env.J_WIDTH)]:[320,390,1440])) test.describe('CMS J '+width,()=>{
  test.use({viewport:{width,height:width===320?568:width===390?844:900},isMobile:width<500,hasTouch:width<500});
  const before=process.env.J_BEFORE==='1',capture=process.env.J_CAPTURE;
  const textDoc=(text=body)=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]});
  const imgDoc=()=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:body}]},{type:'image',attrs:{src:origin+'/__cms/storage/v1/object/public/article-images/old.webp',alt:'Схема урока',mediaId:'00000000-0000-4000-8000-000000000022',width:320,height:200,displaySize:'content',alignment:'center'}}]});
  const Article=(extra:Record<string,unknown>={})=>({id:'local-draft',title,slug:'proportions',status:'published',updated_at:now,category_id:'math',excerpt:body,content_json:textDoc(),cover_image_url:'',cover_image_alt:'',...extra});
  async function shot(page:Page,key:string,target?:ReturnType<Page['locator']>){
    if(target)await target.scrollIntoViewIfNeeded();
    await page.evaluate(()=>document.fonts.ready);
    if(capture)await page.screenshot({path:capture+'/'+test.info().project.name+'-'+width+'-'+key+'.png',animations:'disabled'});
  }
  async function loginCms(page:Page){
    const cms=await installCms(page);cms.state.allowed=true;
    await page.goto('/blog/admin/login/');await signIn(page);await expect(page.getByRole('heading',{name:'Обзор'})).toBeVisible();
    return cms;
  }
  async function createArticle(page:Page){
    const cms=await loginCms(page);await page.getByRole('link',{name:'Новая статья'}).click();
    await page.getByLabel('Заголовок',{exact:true}).fill(title);
    await page.getByRole('combobox',{name:'Рубрика',exact:true}).selectOption('math');
    const editor=page.locator('.ProseMirror[contenteditable=true]');await editor.fill(body);
    return {cms,editor};
  }
  async function editArticle(page:Page,extra:Record<string,unknown>={}){
    const cms=await loginCms(page);cms.articles.push(Article(extra));
    await page.goto('/blog/admin/articles/edit/?id=local-draft');
    await expect(page.getByLabel('Заголовок',{exact:true})).toHaveValue(title);
    await expect(page.getByRole('textbox',{name:'Текст статьи'})).toBeVisible();
    return cms;
  }
  test('J-AD-07 рубрика находится по словам независимо от порядка и ё',async({page})=>{
    const cms=await loginCms(page);
    cms.categories.push({id:'complex',name:'Алгебра и расчёты',slug:'calculation',parent_id:'math',sort_order:1});
    await page.getByRole('link',{name:'Рубрики',exact:true}).click();
    const search=page.getByRole('searchbox',{name:'Найти рубрику'});await search.fill('расчеты алгебра');
    await expect(page.getByText(before?'Рубрики не найдены':'Математика / Алгебра и расчёты',{exact:true})).toBeVisible();
    await shot(page,'J-AD-07',search);
  });
  test('J-AD-08 исчезнувшая рубрика: черновик не публикуется без нового выбора',async({page})=>{
    const {cms}=await createArticle(page);
    cms.categories.splice(0,1);
    await page.getByText('Управление рубриками',{exact:true}).click();await page.getByRole('button',{name:'Обновить рубрики'}).click();
    await expect(page.getByText('Список рубрик обновлен.')).toBeVisible();
    const rub=page.getByRole('combobox',{name:'Рубрика',exact:true});
    await shot(page,'J-AD-08',rub);
    if(!before){await expect(page.getByText('Выбранная рубрика недоступна. Выберите другую.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Опубликовать',exact:true}).click();await expect(page.getByRole('alert')).toContainText('рубрик');expect(cms.calls.filter(c=>c==='POST /rest/v1/articles')).toHaveLength(0)}
  });
  test('J-AD-09 сохранение блокирует редактирование до подтверждения',async({page})=>{
    const {cms}=await createArticle(page);let release!:()=>void;
    cms.state.pendingSave=new Promise<void>(r=>{release=r});
    await page.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect.poll(()=>cms.calls.filter(c=>c==='POST /rest/v1/articles').length).toBe(1);
    const input=page.getByLabel('Заголовок',{exact:true});
    if(before)await expect(input).toBeEditable();else await expect(input).toBeDisabled();
    await shot(page,'J-AD-09',input);release();
    await expect(page.getByRole('heading',{name:'Редактировать статью'})).toBeVisible();
    expect(cms.articles[0].title).toBe(title);
  });
  test('J-AD-10 пустое описание обложки не допускается при публикации',async({page})=>{
    const cms=await editArticle(page,{cover_image_url:'/images/sky.webp',cover_image_alt:'Схема'});
    await page.getByLabel('Описание изображения',{exact:true}).fill('');
    await page.getByRole('button',{name:'Обновить',exact:true}).click();
    if(before){await expect(page.getByText('Опубликовано. Статья появится на сайте после обновления GitHub Pages.',{exact:true})).toBeVisible();}
    else{await expect(page.getByRole('alert')).toContainText('обложк');expect(cms.calls.filter(c=>c==='PATCH /rest/v1/articles')).toHaveLength(0)}
    await shot(page,'J-AD-10',before?page.getByRole('status').last():page.getByRole('alert').last());
  });
  test('J-AD-11 обычный адрес домена становится безопасной https-ссылкой',async({page})=>{
    const {editor}=await createArticle(page);await editor.focus();await page.keyboard.press('ControlOrMeta+a');
    await page.getByRole('button',{name:'Ссылка',exact:true}).click();
    const field=page.getByLabel('Адрес ссылки',{exact:true});await field.fill('example.invalid');
    await page.getByRole('button',{name:'Применить',exact:true}).click();
    if(before){await expect(field).toBeVisible();expect(await field.evaluate(e=>(e as HTMLInputElement).validity.typeMismatch)).toBe(true)}
    else{await expect(field).toHaveCount(0);await expect(editor.locator('a')).toHaveAttribute('href','https://example.invalid')}
    await shot(page,'J-AD-11',before?field:editor);
  });
  test('J-AD-12 предпросмотр не дублирует краткое описание, совпадающее с названием',async({page})=>{
    await editArticle(page,{excerpt:title});
    await page.getByRole('button',{name:'Предпросмотр'}).click();await expect(page.locator('.blog-article h1')).toHaveText(title);
    if(before)await expect(page.locator('.blog-lead')).toHaveText(title);else await expect(page.locator('.blog-lead')).toHaveCount(0);
    await shot(page,'J-AD-12',page.locator('.blog-article'));
  });
  test('J-AD-13 конфликт адреса статьи сообщает о занятом адресе, не о неопределенном сохранении',async({page})=>{
    const {cms}=await createArticle(page);cms.state.conflictSave=true;
    await page.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText(before?'Сохранение не подтверждено':'Такой адрес статьи уже используется');
    await shot(page,'J-AD-13',page.getByRole('alert').last());
    await expect(page.getByLabel('Заголовок',{exact:true})).toHaveValue(title);
    expect(cms.articles).toHaveLength(0);
  });
  test('J-AD-14 временная ошибка проверки доступа допускает повтор, а не ложный выход',async({page})=>{
    const cms=await loginCms(page);cms.state.failAuthProbe=true;
    await page.reload();
    if(before)await expect(page.getByRole('heading',{name:'Вход в админку'})).toBeVisible();
    else{await expect(page.getByRole('alert')).toContainText('Не удалось проверить доступ');}
    await shot(page,'J-AD-14');
    if(!before){cms.state.failAuthProbe=false;await page.getByRole('button',{name:'Повторить проверку'}).click();await expect(page.getByRole('heading',{name:'Обзор'})).toBeVisible()}
  });
  test('J-AD-15 удаление картинки из черновика не удаляет файл опубликованной статьи',async({page})=>{
    const cms=await editArticle(page,{content_json:imgDoc()});
    const editor=page.locator('.ProseMirror');await editor.locator('img').click();
    const del=page.getByRole('button',{name:'Удалить изображение'});await expect(del).toBeVisible();await del.click();
    await expect(editor.locator('img')).toHaveCount(0);
    const reads=cms.calls.filter(c=>c==='GET /rest/v1/media').length;
    if(before)expect(reads).toBe(1);else{expect(reads).toBe(0);await expect(page.getByText('Изображение убрано из текущей версии. Сохраните статью.',{exact:true})).toBeVisible()}
    await shot(page,'J-AD-15',editor);
  });
  test('J-AD-16 неверное описание изображения в исходной статье не роняет предпросмотр',async({page})=>{
    const cms=await editArticle(page,{content_json:imgDoc()});
    const editor=page.locator('.ProseMirror');await editor.locator('img').click();await page.getByLabel('Описание изображения',{exact:true}).last().fill('');
    await page.getByRole('button',{name:'Предпросмотр'}).click();
    if(before){await page.waitForTimeout(500);await shot(page,'J-AD-16');}
    else{await expect(page.getByRole('alert')).toContainText('описание изображения');await shot(page,'J-AD-16',page.getByRole('alert').last());await expect(editor).toBeVisible()}
    expect(cms.calls.filter(c=>c==='PATCH /rest/v1/articles')).toHaveLength(0);
  });

  test('J-AD-17 временный сбой выхода не сообщает об успешном выходе',async({page})=>{
    const cms=await loginCms(page);cms.state.failLogout=true;
    await page.getByRole('button',{name:'Выйти',exact:true}).click();
    if(before)await expect(page.getByRole('heading',{name:'Вход в админку'})).toBeVisible();
    else await expect(page.getByRole('alert')).toContainText('Не удалось выйти');
    await shot(page,'J-AD-17');
    if(!before){cms.state.failLogout=false;await page.getByRole('button',{name:'Выйти',exact:true}).click();await expect(page.getByRole('heading',{name:'Вход в админку'})).toBeVisible()}
  });
  test('J-AD-18 опубликованный блог не дублирует очистку поискового поля',async({page})=>{
    await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto('/blog/');const search=page.getByRole('searchbox',{name:'Поиск статей'});
    await search.fill('числа');await expect(page.getByRole('link',{name:'Сравниваем большие числа',exact:true})).toBeVisible();
    if(before)await expect(page.getByRole('button',{name:'Сбросить поиск',exact:true})).toBeVisible();else await expect(page.getByRole('button',{name:'Сбросить поиск',exact:true})).toHaveCount(0);
    await shot(page,'J-AD-18',search);
  });
  test('J-AD-19 загрузка иллюстрации блокирует публикацию до получения файла',async({page})=>{
    const {cms}=await createArticle(page);
    let release!:()=>void;cms.state.pendingMedia=new Promise<void>(r=>{release=r});
    await page.getByRole('button',{name:'Добавить изображение',exact:true}).click();
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGNcsO8OAymAiSTVoxpGNQwpDQABaQJa8vODqAAAAABJRU5ErkJggg==','base64');
    await page.locator('#editor-image-file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
    await page.locator('#editor-image-alt').fill('Схема урока');
    await page.getByRole('button',{name:'Добавить',exact:true}).click();
    await expect.poll(()=>cms.calls.some(c=>c.startsWith('POST /storage/v1/object/article-images/'))).toBe(true);
    const publish=page.getByRole('button',{name:'Опубликовать',exact:true});
    if(before)await expect(publish).toBeEnabled();else await expect(publish).toBeDisabled();
    await shot(page,'J-AD-19',publish);release();
    if(!before)await expect(publish).toBeEnabled();
  });
});
