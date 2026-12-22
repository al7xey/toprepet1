import { expect, test } from '@playwright/test';
import type { AdminProfile, TutorDocument, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

const apiOrigin = process.env.E2E_API_URL;
const admin: User = {
  id: 'a-recovery',
  role: 'admin',
  name: 'Проверочный администратор',
  email: 'admin-recovery@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};
const title = 'Проверочный диплом';
const docs: TutorDocument[] = [1, 2].map((revision) => ({
  id: 'd-recovery',
  title,
  revision,
  status: 'checking',
  downloadUrl: '/synthetic/document-' + revision,
}));
const tutor: AdminProfile = {
  tutorId: 't-recovery',
  email: 'tutor-recovery@example.invalid',
  submittedAt: '2026-12-19T07:00:00Z',
  profile: {
    name: 'Проверочный репетитор',
    headline: 'Преподаватель математики',
    about: 'Синтетическая анкета',
    approach: '',
    subjects: ['Математика'],
    levels: [],
    experience: '',
    education: [],
    price: 1800,
    introMinutes: 0,
    durations: [60],
    photo: null,
    status: 'review',
    slug: 't-recovery',
  },
};

for (const from of ['documents', 'profiles'] as const) {
  test(`Новая версия документа обновляется из карточки /admin/${from}, без повторной модерации`, async ({ page }) => {
    test.skip(!apiOrigin, 'Требуется HTTP-сборка; ответы подменены, реальные документы недоступны');
    let ready!: () => void;
    const pending = new Promise<void>((resolve) => { ready = resolve; });
    const decisions: unknown[] = [];
    let reads = 0;
    let conflictSent = false;
    await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      const headers = {
        'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'Content-Type',
        'access-control-allow-methods': 'POST, GET, OPTIONS',
      };
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.pathname === '/auth/me') return route.fulfill({ json: admin, headers });
      if (url.pathname === '/admin/' + from) {
        if (from === 'documents') expect(url.searchParams.get('cursor')).toBe('synthetic-start');
        if (conflictSent) reads += 1;
        if (reads === 1) return route.fulfill({ json: { message: 'Временный сбой загрузки' }, status: 503, headers });
        const doc = docs[reads < 3 ? 0 : 1];
        const data = from === 'documents'
          ? { items: [{ ...doc, tutorName: tutor.profile.name }], nextCursor: null }
          : [{ ...tutor, documents: [doc] }];
        return route.fulfill({ json: data, headers });
      }
      if (url.pathname === '/admin/documents/d-recovery' && method === 'POST') {
        decisions.push(route.request().postDataJSON());
        await pending;
        conflictSent = true;
        return route.fulfill({ json: { message: 'Документ заменён', code: 'document_changed' }, status: 409, headers });
      }
      return route.fulfill({ json: [], headers });
    });

    await page.goto('/admin/' + from + (from === 'documents' ? '?cursor=synthetic-start' : ''));
    if (from === 'profiles') await page.getByRole('button', { name: /Открыть анкету: Проверочный репетитор/ }).click();
    const card = from === 'profiles'
      ? page.getByRole('dialog', { name: tutor.profile.name })
      : page.locator('.trk-card').filter({ hasText: title });
    const reject = card.getByRole('button', { name: 'Отклонить документ', exact: true });
    const download = card.getByRole('link', { name: 'Скачать документ' });
    await expect(download).toHaveAttribute('href', docs[0].downloadUrl!);
    await reject.click();
    const cause = card.getByRole('combobox', { name: 'Причина отклонения' });
    await cause.selectOption('other');
    const comment = card.getByRole('textbox', { name: 'Что нужно исправить' });
    await comment.fill('Исправьте читаемость документа.');
    const posted = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/admin/documents/d-recovery'));
    await card.getByRole('button', { name: 'Отклонить и сообщить' }).press('Enter');
    try {
      await posted;
      await expect(cause).toBeDisabled();
      await expect(comment).toBeDisabled();
    } finally { ready(); }

    await expect(card.getByRole('alert')).toBeFocused();
    await expect(card.getByRole('alert')).toContainText('Документ заменён');
    await expect(download).toHaveCount(0);
    await expect(reject).toHaveCount(0);
    const refresh = card.getByRole('button', { name: 'Обновить документ', exact: true });
    await page.keyboard.press('Tab');
    await expect(refresh).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card.getByText('Временный сбой загрузки', { exact: true })).toBeVisible();
    await expect(refresh).toBeFocused();
    await refresh.press('Enter');
    await expect(card.getByText(/Новая версия ещё не появилась/)).toBeVisible();
    await expect(download).toHaveCount(0);
    await refresh.press('Enter');
    await expect(download).toHaveAttribute('href', docs[1].downloadUrl!);
    await expect(download).toBeFocused();
    await expect(download).toBeInViewport();
    await reject.press('Enter');
    await expect(cause).toHaveValue('');
    await expect(card.getByRole('textbox', { name: 'Комментарий (необязательно)' })).toHaveValue('');
    expect(decisions).toEqual([{ approve: false, reason: 'other', comment: 'Исправьте читаемость документа.', expectedRevision: 1 }]);
    expect(reads).toBe(3);
    await expectNoHorizontalScroll(page);
  });
}

test('Конфликт анкеты: новая редакция читается в окне без повтора решения; удалённая закрывается', async ({ page }) => {
  test.skip(!apiOrigin, 'Только синтетические HTTP-ответы');
  const decisions: unknown[] = [];
  let reads = 0;
  let drop = false;
  await page.route(url => url.origin === new URL(apiOrigin!).origin, async route => {
    const headers = { 'access-control-allow-origin': route.request().headers().origin!, 'access-control-allow-credentials':'true',
      'access-control-allow-methods':'GET,POST,OPTIONS', 'access-control-allow-headers':'Content-Type' };
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status:204, headers });
    if (path === '/auth/me') return route.fulfill({ json:admin, headers });
    if (path === '/admin/profiles') {
      reads++;
      const fresh = {...tutor,submittedAt:'2026-12-20T07:00:00Z',profile:{...tutor.profile,headline:'Новая редакция анкеты'}};
      return route.fulfill({ json: drop ? [] : [decisions.length === 0 ? tutor : fresh], headers });
    }
    if (path === '/admin/profiles/' + tutor.tutorId && route.request().method() === 'POST') {
      decisions.push(route.request().postDataJSON());
      return route.fulfill({ status:409, json:{message:'Анкета изменилась',code:'profile_changed'}, headers });
    }
    return route.fulfill({json:[], headers});
  });
  await page.goto('/admin/profiles?status=review');
  await page.getByRole('button', {name:/Открыть анкету: Проверочный/}).click();
  const dialog = page.getByRole('dialog');
  const approve = dialog.getByRole('button', {name:'Одобрить'});
  const refresh = dialog.getByRole('button', {name:'Показать обновлённую анкету'});
  await approve.click();
  await expect(refresh).toBeVisible();
  await expect(approve).toHaveCount(0);
  const initialReads = reads;
  await refresh.click();
  await expect(dialog.getByText('Новая редакция анкеты')).toBeVisible();
  expect(decisions).toHaveLength(1);
  drop = true;
  await approve.click();
  await refresh.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Анкеты больше нет в очереди', {exact:true})).toBeVisible();
  expect(decisions).toHaveLength(2);
  expect(reads - initialReads).toBe(2);
  expect(decisions[0]).toMatchObject({expectedSubmittedAt:tutor.submittedAt});
  expect(decisions[1]).toMatchObject({expectedSubmittedAt:'2026-12-20T07:00:00Z'});
});

test('Позднее сохранение A не закрывает B и не меняет чужую анкету', async ({page}) => {
  test.skip(!apiOrigin, 'Только синтетические HTTP-ответы');
  const second = {...tutor, tutorId:'synth-second',profile:{...tutor.profile,name:'Вторая анкета'}};
  let saved = false;
  let release!: () => void;
  const wait = new Promise<void>(r => { release=r; });
  const posts:string[] = [];
  let refreshes = 0;
  await page.route(url=>url.origin===new URL(apiOrigin!).origin,async route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    const headers={'access-control-allow-origin':req.headers().origin!, 'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS', 'access-control-allow-headers':'Content-Type'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(path==='/auth/me')return route.fulfill({json:admin,headers});
    if(path==='/admin/profiles'){
      if(saved)refreshes++;
      return route.fulfill({json:saved?[second]:[tutor,second],headers});
    }
    if(req.method()==='POST'){
      posts.push(path);
      await wait;
      saved=true;
      return route.fulfill({json:{...tutor,profile:{...tutor.profile,status:'published'}},headers});
    }
    return route.fulfill({json:[],headers});
  });
  await page.goto('/admin/profiles?status=review');
  await page.getByRole('button',{name:/Открыть анкету: Проверочный/}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Одобрить'}).click();
  await expect.poll(()=>posts.length).toBe(1);
  try{
    await dialog.getByRole('button',{name:'Закрыть'}).click();
    await page.getByRole('button',{name:/Открыть анкету: Вторая анкета/}).click();
    await expect(dialog.getByRole('heading',{name:'Вторая анкета'})).toBeVisible();
    // Start observing the short-lived toast before the controlled response is released.
    const announced = expect(page.getByText('Анкета доступна ученикам: Проверочный репетитор')).toBeVisible();
    release();
    await announced;
  }finally{release();}
  await expect.poll(()=>refreshes).toBeGreaterThan(0);
  await expect(dialog.getByRole('heading',{name:'Вторая анкета'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Одобрить'})).toBeEnabled();
  expect(posts).toEqual(['/admin/profiles/'+tutor.tutorId]);
});
