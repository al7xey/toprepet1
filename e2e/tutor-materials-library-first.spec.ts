import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('Ученики → Материалы: сначала опубликованные записи, затем новый материал без потери черновика', async ({page, baseURL},info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальная демо-библиотека');
  await login(page,'tutor');
  await page.evaluate(() => {
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const tutor=s.users.find((u:{id:string})=>u.id===s.sessionUserId).tutorId;
    s.learning ??= {materials:{},records:[],shares:[],ready:{}};
    s.learning.materials[tutor]=['Past Simple: короткие ответы','Вопросы в Present Simple','Чек-лист перед контрольной'].map((title,i)=>({
      id:'sample-'+i,title,subject:'Английский язык',body:'Разберите пример и составьте два своих предложения.',createdAt:'2026-12-01T10:00:00Z',
    }));
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/tutor/students');
  await page.getByRole('link',{name:'Материалы',exact:true}).click();
  const first=page.getByRole('heading',{name:'Past Simple: короткие ответы',exact:true});
  await expect(first).toBeVisible();
  const capture=process.env.MATERIAL_LIBRARY_CAPTURE;
  if(capture) await page.screenshot({path:capture+'-'+info.project.name+'.png'});
  await expect(first).toBeInViewport({ratio:1});
  const visibleOrder = await first.evaluate(node => {
    const field = document.querySelector('.wr-material-editor input')!;
    return { top: node.getBoundingClientRect().top, half: innerHeight / 2,
      beforeEditor: Boolean(node.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING) };
  });
  expect(visibleOrder.beforeEditor).toBe(true);
  expect(visibleOrder.top).toBeLessThan(visibleOrder.half);
  await page.getByRole('button',{name:'Добавить материал',exact:true}).click();
  const title=page.getByRole('textbox',{name:'Название',exact:true});
  await expect(title).toBeFocused();
  await title.fill('Проверка чтения');
  await page.getByRole('textbox',{name:'Текст материала'}).fill('Прочитайте текст и выпишите глаголы.');
  await page.getByRole('button',{name:'Добавить в анкету'}).click();
  await expect(page.getByRole('heading',{name:'Проверка чтения',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Проверка чтения',exact:true})).toBeInViewport({ratio:1});
});
