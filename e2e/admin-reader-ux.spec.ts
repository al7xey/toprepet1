import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

async function shot(page:Page,key:string) {
  if(process.env.ADMIN_UX_PROOF) await page.screenshot({path:process.env.ADMIN_UX_PROOF+'/'+page.viewportSize()?.width+'-'+key+'.png', animations:'disabled'});
}
test.beforeEach(async({page, baseURL})=>{
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !!process.env.E2E_API_URL,'Локальный деморежим без внешних API');
  await page.context().route('**/*', route=> new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort());
});

test('поиск документов ведет к разделу, сохраняет запрос при возврате и открывает сравнение тарифов',async({page})=>{
  await page.goto('/legal/');
  const search=page.getByRole('searchbox',{name:'Поиск по документам и разделам'});
  await search.fill('возврат');
  const match=page.getByRole('link',{name:'Возврат денег',exact:true});
  await expect(match).toBeVisible(); await expectNoHorizontalScroll(page); await shot(page,'legal-results');
  await match.click();
  await expect(page).toHaveURL(/\/payment-refund\/#refund$/);
  await expect(page.getByRole('heading',{name:'Возврат денег',exact:true})).toBeFocused();
  await page.getByRole('link',{name:'Все документы'}).click(); await expect(search).toHaveValue('возврат');
  await search.fill('xxxxxx'); await expect(page.getByText('Раздел не найден')).toBeVisible();
  await page.getByRole('button',{name:'Все документы'}).click(); await expect(search).toHaveValue('');
  await search.fill('подписки'); await page.getByRole('link',{name:'Подписки TopRepet',exact:true}).click();
  await page.getByRole('link',{name:'сравнить на странице тарифов',exact:true}).click();
  await expect(page).toHaveURL(/\/pricing\/?$/);
});

test('журнал отмен фильтрует участников и время, очередь документов возвращается на нужную страницу',async({page})=>{
  await login(page,'admin');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)??'{}');
    if(!s.tutors?.length || !s.sessionUserId) throw new Error('Требуется синтетический администратор');
    s.lessons=['Учебный А','Учебный Б','Иной'].map((studentName,i)=>({id:'fixture-'+i,tutorName:'Тестовый репетитор',studentName,status:'cancelled',start:'2026-12-01T12:00:00Z',cancelledAt:['2026-12-01T11:00:00Z','2026-12-01T01:00:00Z',null][i]}));
    s.documents={[s.tutors[0].id]:Array.from({length:201},(_,i)=>({id:'doc-'+String(i+1).padStart(3,'0'), title:'Документ '+String(i+1).padStart(3,'0'),status:'checking',revision:1, downloadUrl:null}))};
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/admin/cancellations');
  const search=page.getByRole('searchbox',{name:'Поиск по участникам'});
  await search.fill('учебный'); await expect(page.getByText('Найдено: 2 из 3')).toBeVisible();
  await page.getByLabel('Время отмены').selectOption('late'); await expect(page.getByText('Найдено: 1 из 3')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1); await expectNoHorizontalScroll(page); await shot(page,'cancellations');
  await page.getByLabel('Время отмены').selectOption('unknown'); await expect(page.getByRole('article')).toHaveCount(0);
  await search.fill(''); await expect(page.getByRole('article')).toHaveCount(1); await expect(page.getByRole('article')).toContainText('Иной');
  await page.getByRole('button',{name:'Сбросить фильтры'}).click(); await expect(page.getByRole('article')).toHaveCount(3);
  await page.goto('/admin/documents');
  const doc=(n:string)=>page.getByText('Документ '+n,{exact:true});
  await expect(doc('001')).toBeVisible(); await page.getByRole('button',{name:'Следующие документы'}).click();
  await expect(doc('101')).toBeVisible(); await page.getByRole('button',{name:'Следующие документы'}).click();
  await expect(doc('201')).toBeVisible(); await expectNoHorizontalScroll(page); await shot(page,'documents');
  await page.getByRole('button',{name:'Предыдущая страница'}).click(); await expect(doc('101')).toBeVisible();
  await page.getByRole('button',{name:'К началу очереди'}).click(); await expect(doc('001')).toBeVisible();
});
