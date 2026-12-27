import { expect,test } from '@playwright/test';
import { login } from './helpers';

test('Фото в демо сохраняется отдельно, несохранённое имя не отправляется', async ({page},info)=>{
  await login(page,'student');
  await page.goto('/me/account/settings?section=data');
  const name=page.getByRole('textbox',{name:'Имя',exact:true});
  await expect(name).toBeVisible({timeout:30000});
  const old=await name.inputValue();
  const pick=page.getByLabel('Изменить фото');
  expect(await pick.evaluate(e=>e.closest('form')===null)).toBe(true);
  await expect(page.getByText('Сохраняется сразу после выбора')).toBeVisible();
  if (process.env.PHOTO49_PROOF) await page.screenshot({path:process.env.PHOTO49_PROOF+'/after-'+(info.project.name==='phone'?'390':'1440')+'.png'});
  await name.fill('Несохранённое имя');
  // Generate a plain synthetic tile, not a real person's portrait.
  const tile=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d')!;ctx.fillStyle='#8794a2';ctx.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]});
  await pick.setInputFiles({name:'demo-tile.png',mimeType:'image/png',buffer:Buffer.from(tile,'base64')});
  await expect(page.getByText('Фото обновлено',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Назад',exact:true}).press('Enter');
  const discard=page.getByRole('dialog',{name:'Выйти без сохранения?'});await expect(discard).toBeVisible();
  await discard.getByRole('button',{name:'Выйти',exact:true}).click();
  await page.getByRole('button',{name:'Личные данные',exact:true}).click();
  await expect(name).toHaveValue(old);
  await expect(page.locator('.trk-settings-who img')).toHaveAttribute('src',/^data:image\//);
});
