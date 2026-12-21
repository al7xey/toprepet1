import { expect, test, type Page } from '@playwright/test';

const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

async function previewWorkspace(page: Page, baseURL: string, api: string, width: number, height: number) {
  const origin = new URL(baseURL).origin;
  const date = '2030-01-08T14:00:00Z';
  const thread = { id: 'preview-only', title: 'Проверка предпросмотра', createdAt: date, updatedAt: date, lastText: '', matchedCount: 0, requestId: null };
  const fixtures = new Map<string, unknown>([
    ['/auth/me', { id: 'photo-test', name: 'Тестовый ученик', email: 'preview@example.invalid', role: 'student', emailVerified: true, onboarded: true }],
    ['/assistant/status', { ai: false, provider: null, photo: true, photoProvider: 'stub', matching: false, photoMaxAgeSeconds: 600 }],
    ['/assistant/threads', [thread]],
    ['/assistant/threads/preview-only', { thread, messages: [], pendingPhotoId: null }],
  ]);
  const attemptedWrites: string[] = [];
  const isApi = (url: URL) => url.origin === api || (url.origin === origin && url.pathname.startsWith('/api/'));
  await page.route(url => isApi(url) || url.origin !== origin, route => {
    const url = new URL(route.request().url());
    if (isApi(url)) {
      const method = route.request().method();
      if (method !== 'GET' && method !== 'OPTIONS') {
        attemptedWrites.push(url.pathname);
        return route.abort();
      }
      return route.fulfill({
        json: method === 'OPTIONS' ? {} : (fixtures.get(url.pathname.replace(/^\/api\//, '/')) ?? []),
        headers: {
          'access-control-allow-origin': origin,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': 'Content-Type, X-CSRFToken',
          'access-control-allow-methods': 'GET, OPTIONS',
        },
      });
    }
    return route.abort();
  });
  await page.setViewportSize({ width, height });
  await page.goto('/me/chats/assistant');
  return attemptedWrites;
}

for (const [width, height] of [[320, 568], [390, 844]]) {
  test(`проценты обрезки не переносятся на ${width}px, фото остаётся локальным`, async ({ page, baseURL }, info) => {
    const api = process.env.E2E_API_URL ?? '';
    test.skip(info.project.name !== 'phone' || !loopback.test(api) || !loopback.test(baseURL ?? ''),
      'Сборка с HTTP-клиентом на локальном стенде, API заменяется изолированной фикстурой');
    const attemptedWrites = await previewWorkspace(page, baseURL!, api, width, height);
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 480; canvas.height = 180;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#333';
      ctx.fillText('2x + 3 = 11', 50, 50);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const attach = page.getByRole('button', { name: 'Прикрепить фото задания' });
    const dialog = page.getByRole('dialog', { name: 'Проверьте фото задания' });
    const open = async () => {
      await expect(attach).toBeEnabled();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), attach.tap()]);
      await chooser.setFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await expect(dialog.getByRole('img', { name: 'Локальный предпросмотр фото задания' })).toHaveAttribute('src', /^blob:/);
      await expect(dialog.getByRole('button', { name: 'Отправить фото', exact: true })).toBeEnabled();
      await dialog.getByText('Обрезать фото', { exact: true }).tap();
    };
    await open();
    await page.evaluate(() => document.fonts.ready);
    const slider = dialog.getByRole('slider', { name: /слева/i });
    const output = dialog.locator('.as-crop-side').first().locator('output');
    for (const [value, key] of [[0, 'Home'], [9, ''], [10, 'ArrowRight'], [90, 'End']] as const) {
      if (key) await slider.press(key);
      else await slider.fill(String(value));
      await expect(slider).toBeFocused();
      await expect(slider).toHaveValue(String(value));
      await expect(output).toHaveText(`${value}%`);
      await expect(output).toBeInViewport();
      const layout = await output.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el); // Include both text nodes: digits and percent sign.
        const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top)));
        const box = el.getBoundingClientRect();
        const text = range.getBoundingClientRect();
        const row = el.parentElement!;
        const input = row.querySelector('input')!.getBoundingClientRect();
        return { lines: lines.size, fits: text.left >= box.left - .5 && text.right <= box.right + .5,
          separate: input.right <= box.left + .5, ample: input.width >= row.clientWidth / 2 };
      });
      expect(layout, `${value}% на ширине ${width}px`).toEqual({ lines: 1, fits: true, separate: true, ample: true });
    }
    await dialog.getByRole('button', { name: 'Сбросить обрезку', exact: true }).tap();
    await expect(output).toHaveText('0%');
    await slider.fill('10');
    const cancel = dialog.getByRole('button', { name: 'Отмена', exact: true });
    await cancel.tap();
    await expect(dialog).toHaveCount(0);
    await open();
    await expect(output).toHaveText('0%');
    await cancel.tap();
    await expect(dialog).toHaveCount(0);
    expect(attemptedWrites).toEqual([]);
  });
}

for (const [width, height] of [[320, 568], [390, 844]]) {
  test(`ошибки формата и размера фото различаются, ${width}px`, async ({ page, baseURL }, info) => {
    const api = process.env.E2E_API_URL ?? '';
    test.skip(info.project.name !== 'phone' || !loopback.test(api) || !loopback.test(baseURL ?? ''),
      'Локальная сборка с синтетическим HTTP API; фото не отправляется');
    const attemptedWrites = await previewWorkspace(page, baseURL!, api, width, height);
    const attach = page.getByRole('button', { name: 'Прикрепить фото задания' });
    await expect(attach).toBeEnabled();
    const file = page.locator('.as-compose input[type=file]');
    const error = page.locator('.as-compose').getByRole('alert');
    const preview = page.getByRole('dialog', { name: 'Проверьте фото задания' });
    const capture = async (label: string) => {
      if (!process.env.TOPREPET_UPLOAD_ERRORS_PROOF) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${process.env.TOPREPET_UPLOAD_ERRORS_PROOF}-${width}-${label}.png`, animations: 'disabled' });
    };
    await file.setInputFiles({ name: 'synthetic.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') });
    await expect(error).toBeVisible();
    const wrongType = await error.innerText();
    await expect(preview).toHaveCount(0);
    await capture('format');

    await file.setInputFiles({ name: 'synthetic-large.png', mimeType: 'image/png', buffer: Buffer.alloc(8 * 1024 * 1024 + 1) });
    await expect(error).toBeVisible();
    const tooLarge = await error.innerText();
    await expect(preview).toHaveCount(0);
    await capture('size');

    const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);
    await file.setInputFiles({ name: 'synthetic-valid.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(preview).toBeVisible();
    await expect(error).toHaveCount(0);
    await preview.getByRole('button', { name: 'Отмена', exact: true }).tap();
    await expect(preview).toHaveCount(0);
    expect(attemptedWrites).toEqual([]);
    expect(wrongType).toContain('Формат файла не поддерживается. Выберите JPG, PNG или WebP.');
    expect(tooLarge).toContain('Фото больше 8 МБ. Уменьшите его размер или выберите другое.');
  });
}

for (const [width, height] of [[320, 568], [390, 844]]) {
  test(`свёрнутая обрезка сохраняет описание кадра на ${width}px`, async ({ page, baseURL }, info) => {
    const api = process.env.E2E_API_URL ?? '';
    test.skip(info.project.name !== 'phone' || !loopback.test(api) || !loopback.test(baseURL ?? ''), 'Только локальная HTTP-фикстура');
    const writes = await previewWorkspace(page, baseURL!, api, width, height);
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 480; canvas.height = 180;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#eef4ff'; ctx.fillRect(0,0,480,180);
      ctx.fillStyle = '#2c3150'; ctx.font = '24px sans-serif'; ctx.fillText('2x + 3 = 11', 90, 90);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Прикрепить фото задания' }).tap(),
    ]);
    await chooser.setFiles({ name:'synthetic-cut.png',mimeType:'image/png',buffer:Buffer.from(png,'base64') });
    const dialog = page.getByRole('dialog',{name:'Проверьте фото задания'});
    const summary=dialog.locator('.as-crop summary');
    const left=dialog.getByRole('slider',{name:/слева/i});
    const top=dialog.getByRole('slider',{name:/сверху/i});
    const proof=process.env.TOPREPET_CROP_SUMMARY_PROOF;
    const descriptions:string[]=[];
    const fold=async (name:string)=>{
      await summary.tap();
      await expect(left).not.toBeVisible();
      descriptions.push((await summary.innerText()).replace(/\s+/g,' '));
      if(proof) await dialog.screenshot({path:`${proof}-${width}-${name}.png`,animations:'disabled'});
    };
    await expect(dialog.getByRole('button',{name:'Отправить фото',exact:true})).toBeEnabled();
    await expect(summary).toHaveText('Обрезать фото');
    await summary.tap();
    await left.fill('11');
    await fold('one');
    await summary.tap();
    await expect(left).toHaveValue('11');
    await top.fill('12');
    await fold('two');
    const edgeLineCounts = await summary.evaluate((node) => {
      const text = node.firstChild;
      if (!(text instanceof Text)) return [];
      return [...(text.data.matchAll(/(?:слева|сверху)\s+\d+%/g))].map(({ 0: phrase, index }) => {
        const range = document.createRange();
        range.setStart(text, index ?? 0);
        range.setEnd(text, (index ?? 0) + phrase.length);
        return new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top))).size;
      });
    });
    expect(edgeLineCounts).toEqual([1, 1]);
    await summary.tap();
    await dialog.getByRole('button',{name:'Сбросить обрезку',exact:true}).tap();
    await fold('reset');
    await dialog.getByRole('button',{name:'Отмена',exact:true}).tap();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(descriptions).toEqual(['Обрезка: слева 11%', 'Обрезка: слева 11%, сверху 12%', 'Обрезать фото']);
  });
}

test('в предпросмотре фото отправка идёт первой, отмена остаётся вторичной', async ({page,baseURL},info) => {
  const api=process.env.E2E_API_URL ?? '';
  test.skip(info.project.name!=='phone' || !loopback.test(api) || !loopback.test(baseURL ?? ''),'Только локальная HTTP-фикстура');
  const writes=await previewWorkspace(page,baseURL!,api,390,844);
  const bytes=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=300;canvas.height=120;
    const context=canvas.getContext('2d')!;
    context.fillStyle='#eef4ff'; context.fillRect(0,0,300,120);
    context.fillStyle='#252a40'; context.fillText('2x + 3 = 11',30,50);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const [chooser]=await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button',{name:'Прикрепить фото задания'}).tap(),
  ]);
  await chooser.setFiles({name:'synthetic-review.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
  const dialog=page.getByRole('dialog',{name:'Проверьте фото задания'});
  const foot=dialog.locator('.trk-modal-foot');
  const primary=foot.getByRole('button',{name:'Отправить фото',exact:true});
  const secondary=foot.getByRole('button',{name:'Отмена',exact:true});
  await expect(primary).toBeEnabled();
  if (process.env.TOPREPET_FORM_HIERARCHY_PROOF) await foot.screenshot({path:`${process.env.TOPREPET_FORM_HIERARCHY_PROOF}-photo.png`,animations:'disabled'});
  await expect(foot.getByRole('button')).toHaveText(['Отправить фото','Отмена']);
  expect((await primary.boundingBox())!.y).toBeLessThan((await secondary.boundingBox())!.y);
  await secondary.tap();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);
});
