import fs from 'node:fs';
import path from 'node:path';
import { expect,type Page } from '@playwright/test';

export function account(role:'student'|'tutor'|'admin'):{email:string;password:string} {
  const dir=process.env.E2E_FIXTURE_DIR;
  const loopback=/^http:\/\/127\.0\.0\.1:\d+$/;
  if(!dir || !path.basename(dir).startsWith('toprepet-e2e-') || !loopback.test(process.env.E2E_API_URL??'') || !loopback.test(process.env.E2E_BASE_URL??'')) throw new Error('Disposable local accounts required');
  const file=path.join(dir,'accounts.json');
  if((fs.statSync(file).mode & 0o077)!==0) throw new Error('Test account file must be private');
  const result=JSON.parse(fs.readFileSync(file,'utf8'))[role];
  if(!result?.email?.endsWith('@example.invalid') || !result?.password) throw new Error('New synthetic identity required');
  return result;
}

export async function login(page:Page,role:'student'|'tutor'|'admin') {
  const user=account(role);
  await page.goto('/login');
  await page.getByLabel('Почта',{exact:true}).fill(user.email);
  await page.getByLabel('Пароль',{exact:true}).fill(user.password);
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(page).not.toHaveURL(/\/login/);
}
