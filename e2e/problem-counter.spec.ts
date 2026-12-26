import {expect,test} from '@playwright/test';
import {login} from './helpers';
test.setTimeout(150000);

test('problem details distinguish the minimum from the maximum as the user types',async({page},info)=>{
 await login(page,'student','demo',60000); await page.goto('/me/lessons/l-7/problem');
 const field=page.getByRole('textbox',{name:'Подробности'}); await field.waitFor();
 await field.fill('Это описание проблемы с подключением к занятию.');
 await field.scrollIntoViewIfNeeded();
 if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/problem-counter-'+process.env.UX_PHASE+'-'+info.project.name+'.png'});
 const hint=page.locator('id='+await field.getAttribute('aria-describedby'));
 await expect(hint).toContainText(' / 1500');
 await expect(hint).not.toContainText('минимум');
 await field.fill(''); await expect(field).toHaveAccessibleDescription(/Не менее 20 символов/);
 await field.fill('🙂'.repeat(1501)); await expect(field).toHaveValue('🙂'.repeat(1501));
 await expect(field).toHaveAccessibleDescription('Сократите текст до 1500 символов');
 await field.fill('🙂'.repeat(1500));
 await expect(field).toHaveAccessibleDescription('1500 / 1500');
});

test('future lesson opens the lesson details rather than an unusable report form',async({page},info)=>{
 await login(page,'student','demo',60000);
 await page.goto('/me/lessons/l-1/problem');
 await page.getByRole('heading',{name:'Сообщить о проблеме'}).waitFor();
 if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/problem-window-'+process.env.UX_PHASE+'-'+info.project.name+'.png'});
 await expect(page.getByRole('textbox',{name:'Подробности'})).toHaveCount(0);
 await expect(page.getByText('Сообщить о проблеме можно после начала урока.')).toBeVisible();
 await page.getByRole('link',{name:'К уроку'}).click();await expect(page).toHaveURL(/\/me\/lessons\/l-1\/?$/);
});

test('confirmed student lesson points to the meeting details in chat without a second status',async({page},info)=>{
 await login(page,'student','demo',60000);await page.goto('/me/lessons/l-1');
 const cue=page.getByText('Ссылку или место встречи согласуйте в переписке.'); await cue.waitFor();
 const chat=page.getByRole('link',{name:'Открыть переписку'});await chat.scrollIntoViewIfNeeded();
 if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/meeting-cue-'+process.env.UX_PHASE+'-'+info.project.name+'.png'});
 await expect(page.getByText('Подтверждён',{exact:true})).toHaveCount(1); await expect(page.getByText('Видеозвонка на платформе нет.',{exact:false})).toHaveCount(0);
 await chat.click();await expect(page).toHaveURL(/\/me\/chats\//);
});
