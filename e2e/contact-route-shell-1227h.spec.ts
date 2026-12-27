import {expect, test} from '@playwright/test';
import {login} from './helpers';

// Synthetic demo accounts only: opening a conversation may create a local
// fixture. The guest draft test never sends a message.
test.skip(!!process.env.E2E_API_URL,'Проверяем безопасные демонстрационные аккаунты');

test('Ученик: адрес нового диалога не вкладывает кабинет в публичную шапку',async({page})=>{
  await login(page,'student');
  await page.goto('/me/chats/new');
  await expect(page.getByText('Не выбран репетитор',{exact:true})).toBeVisible();
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('#main')).toHaveCount(1);
  await expect(page.locator('.trh-public-nav')).toHaveCount(0);
  await expect(page.locator('.wash.trk-app')).toHaveCount(1);
  await page.getByRole('link',{name:'Найти репетитора',exact:true}).click();
  await expect(page).toHaveURL(/\/teachers/);
  await expect(page.locator('.tutor-card').first()).toBeVisible();
});

test('Контакт из каталога сохраняет ту же оболочку, пока открывается переписка',async({page})=>{
  await login(page,'student');
  await page.goto('/teachers/dmitry-volkov/');
  await expect(page.getByRole('button',{name:'Написать',exact:true})).toBeVisible();
  // Public SSR can paint a profile before api.me verifies the student. The
  // persistent shell starts only after role verification, not at public HTML.
  await expect(page.locator('.wash.trk-app')).toBeVisible();
  await expect(page.locator('.trh-public-nav')).toHaveCount(0);
  await expect(page.locator('main')).toHaveCount(1);
  await page.evaluate(()=>{
    const frame=document.querySelector('.wash.trk-app');
    const identity={frame,duplicate:false,replaced:false};
    const observer=new MutationObserver(()=>{
      if(document.querySelectorAll('main').length>1)identity.duplicate=true;
      if(document.querySelector('.wash.trk-app')!==frame)identity.replaced=true;
    });
    observer.observe(document.body,{childList:true,subtree:true});
    (window as typeof window&{contactIdentity?:typeof identity}).contactIdentity=identity;
  });
  await page.getByRole('button',{name:'Написать',exact:true}).click();
  await expect(page).toHaveURL(/\/me\/chats\/(?!new(?:\?|$))[^/?#]+/);
  await expect(page.locator('main')).toHaveCount(1);
  const result=await page.evaluate(()=>{
    const state=(window as typeof window&{contactIdentity?:{frame:Element|null;duplicate:boolean;replaced:boolean}}).contactIdentity;
    return {same:!!state?.frame&&document.querySelector('.wash.trk-app')===state.frame,duplicate:state?.duplicate,replaced:state?.replaced};
  });
  expect(result).toEqual({same:true,duplicate:false,replaced:false});
});

test('Гостевой черновик после входа остаётся в кабинете и не отправляется сам',async({page})=>{
  await page.goto('/teachers/dmitry-volkov/');
  await page.getByRole('button',{name:'Написать',exact:true}).click();
  const text='Здравствуйте! Можно узнать о занятиях?';
  await expect(page.getByRole('heading',{name:'Сообщение',exact:true})).toBeVisible();
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('.trh-public-nav')).toHaveCount(1);
  await page.getByLabel('Ваше сообщение').fill(text);
  await page.getByRole('button',{name:'Войти и продолжить',exact:true}).click();
  await expect(page).toHaveURL(/\/login.*next=/);
  await page.locator('input[type=email]').fill('olga@mail.ru');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('main button[type=submit]').click();
  await expect(page).toHaveURL(/\/me\/chats\/new.*draft=/);
  await expect(page.getByLabel('Ваше сообщение')).toHaveValue(text);
  await expect(page.getByRole('button',{name:'Отправить сообщение',exact:true})).toBeVisible();
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('.trh-public-nav')).toHaveCount(0);
  await expect(page.locator('.wash.trk-app')).toHaveCount(1);
});
