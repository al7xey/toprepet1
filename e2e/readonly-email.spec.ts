import { expect, test } from '@playwright/test';
import { login, ACCOUNTS } from './helpers';

test('Адрес для входа отличается от редактируемого имени и доступен для копирования', async ({page},info) => {
  await login(page,'student');
  await page.goto('/me/account/settings?section=data');
  const name=page.getByRole('textbox',{name:'Имя',exact:true});
  const email=page.getByRole('textbox',{name:'Почта для входа'});
  await expect(name).toBeEditable();
  await expect(email).toHaveValue(ACCOUNTS.student);
  await expect(email).not.toBeEditable();
  await expect(email).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(email).toHaveCSS('border-top-width','0px');
  if (process.env.EMAIL43_PROOF) await page.screenshot({path:process.env.EMAIL43_PROOF+'/after-'+(info.project.name==='phone'?'390':'1440')+'.png',fullPage:true});
  await name.focus(); await page.keyboard.press('Tab'); await expect(email).toBeFocused();
  await email.press('ControlOrMeta+a');
  expect(await email.evaluate((node:HTMLInputElement) => node.value.slice(node.selectionStart!,node.selectionEnd!))).toBe(ACCOUNTS.student);
});
