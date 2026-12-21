import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

for (const from of ['documents', 'profiles'] as const) {
  test(`/admin/${from}: документ без файла не помечен готовым к проверке`, async ({page,baseURL}, info) => {
    test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Изолированное локальное демо');
    const origin = new URL(baseURL!).origin;
    await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
    await login(page,'admin');
    const noFile = 'Тестовый сертификат без вложения';
    const withFile = 'Тестовый сертификат с вложением';
    const tutor = await page.evaluate(({noFile,withFile}) => {
      const storageKey='toprepet-mock-v5';
      const state=JSON.parse(localStorage.getItem(storageKey) ?? '{}');
      const tutor = state.tutors.find((item: {id:string}) => state.documents[item.id]?.some((doc: {id:string})=>doc.id==='d-2'));
      state.documents[tutor.id] = [
        {id:'test-no-attachment',revision:1,title:noFile,status:'checking'},
        {id:'test-ok-attachment',revision:1,title:withFile,status:'checking',downloadUrl:'/synthetic/fixture.pdf'},
      ];
      localStorage.setItem(storageKey,JSON.stringify(state));
      return state.profiles[tutor.id]?.name ?? tutor.name;
    },{noFile,withFile});
    await page.goto('/admin/' + from);
    const scope = from === 'profiles' ? page.getByRole('dialog',{name:tutor}) : page.getByRole('main');
    if(from === 'profiles') await page.getByRole('button',{name:'Открыть анкету: '+tutor}).click();
    const card = (title: string) => scope.locator('.wr-doc-review').filter({has:page.getByRole('heading',{name:title,exact:true})});
    const missing=card(noFile), ready=card(withFile);
    await expect(missing.getByRole('heading')).toBeVisible();
    await expect(missing.getByRole('link',{name:'Скачать документ'})).toHaveCount(0);
    await expect(missing.getByRole('button',{name:'Подтвердить документ'})).toHaveCount(0);
    await expect(missing.getByRole('button',{name:'Отклонить документ'})).toHaveCount(0);
    await expect(ready.getByText('Ожидает проверки',{exact:true})).toBeVisible();
    await expect(ready.getByRole('button',{name:'Подтвердить документ'})).toBeEnabled();
    await expect(ready.getByRole('link',{name:'Скачать документ'})).toHaveAttribute('href','/synthetic/fixture.pdf');
    await expectNoHorizontalScroll(page);
    if(process.env.TOPREPET_DOC_STATUS_PROOF) await missing.screenshot({path:`${process.env.TOPREPET_DOC_STATUS_PROOF}-${info.project.name}-${from}.png`,animations:'disabled'});
    await expect(missing.getByText('Файл не приложен',{exact:true})).toBeVisible();
    await expect(missing.getByText('Ожидает проверки',{exact:true})).toHaveCount(0);
  });
}
