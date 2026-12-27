import {test, expect} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
for(const [role,product,plan,price,pathname,label] of [
  ['student','plus','Plus',199,'/teachers','Найти репетитора'],
  ['tutor','pro','Pro',499,'/tutor/requests','Посмотреть заявки'],
] as const) {
  test('Без сервера '+plan+': условия отдельно от подключения',async({page})=>{
    test.skip(!!process.env.E2E_API_URL,'Публичная сборка без платежного сервера');
    await login(page,role);
    await page.goto('/account/subscription?product='+product);
    const offer=page.getByRole('main');
    await expect(offer.getByRole('heading',{name:'Платный доступ пока не запущен'})).toBeVisible();
    await expect(offer.getByRole('button',{name:/пробные|купить|покупка/})).toHaveCount(0);
    const summary=offer.locator('summary').filter({hasText:'Что входит в '+plan});
    await expect(offer.locator('.p-plan-identity')).toContainText(price+' ₽ за 30 дней');
    await expect(summary.locator('..')).not.toHaveAttribute('open','');
    await summary.click();
    await expect(offer.getByRole('list',{name:'Возможности '+plan})).toBeVisible();
    await expect(offer.getByRole('link',{name:'Бесплатные возможности'})).toHaveAttribute('href','/pricing/#pricing-'+role);
    await expectNoHorizontalScroll(page);
    if(process.env.SUBSCRIPTION_PROOF)await page.screenshot({path:process.env.SUBSCRIPTION_PROOF+'/'+product+'-offline-'+process.env.SUBSCRIPTION_PHASE+'.png',fullPage:true});
    const free=offer.getByRole('link',{name:label,exact:true});
    await expect(free).toHaveAttribute('href',pathname);await free.click();
    await expect(page).toHaveURL(new RegExp(pathname));
  });
}
