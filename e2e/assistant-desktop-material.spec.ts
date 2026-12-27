import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

for(const size of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  test(`ИИ-чат ${size.width}: единый белый матовый холст, история сохраняет черновик`,async({page,baseURL,browserName})=>{
    test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Локальные демонстрационные данные');
    await page.setViewportSize(size);
    await login(page,'student');
    await page.goto('/me/chats/assistant');
    const input=page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});
    await expect(input).toBeVisible();
    // The local demo deliberately offers tutor matching, not an external
    // provider. Keep the greeting and explicit unavailable-actions contract.
    await expect(page.getByText('Помогу подобрать репетитора по предмету. Разбор заданий сейчас недоступен.')).toBeVisible();
    const workspace=page.locator('.assistant-workspace');
    const root=workspace.locator(':scope > .tg-main');
    for(const layer of [workspace,root]){
      await expect(layer).toHaveCSS('background-image','none');
      await expect(layer).toHaveCSS('backdrop-filter','none');
      expect(await layer.evaluate(el=>{for(let node:Element|null=el;node;node=node.parentElement){const s=getComputedStyle(node);if(s.backgroundImage!=='none'||s.backdropFilter!=='none')return 'optics';if(s.backgroundColor!=='rgba(0, 0, 0, 0)')return s.backgroundColor;}return 'no canvas';})).toBe('rgb(255, 255, 255)');
    }
    const composer=workspace.locator('.tr-chat-entry');
    await expect(composer).toHaveCSS('background-color','rgb(255, 255, 255)');
    await expect(composer).toHaveCSS('background-image','none');
    await expect(composer).toHaveCSS('backdrop-filter','none');
    if(process.env.TOPREPET_ASSISTANT_PROOF){
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:`${process.env.TOPREPET_ASSISTANT_PROOF}/assistant-${size.width}-${browserName}.png`,animations:'disabled'});
    }
    const initialMessages=await workspace.locator('.as-item').count();
    await expect(page.getByRole('button',{name:'Разобрать задачу',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Проверить решение',exact:true})).toHaveCount(0);
    const choice=page.getByRole('button',{name:'Найти репетитора',exact:true});
    await expect(choice).toBeVisible();
    expect(await choice.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await choice.click();
    await expect(input).toHaveValue('Подбери репетитора по ');
    await expect(input).toBeFocused();
    await expect(workspace.locator('.as-item')).toHaveCount(initialMessages);
    await input.fill('');
    await input.fill('Локальный черновик: задача о процентах');
    await page.getByRole('button',{name:'История разговоров с ИИ-помощником'}).click();
    const history=page.locator('.as-history-pane');
    await expect(history).toBeVisible();
    await expect(history).toHaveCSS('background-color','rgb(255, 255, 255)');
    await expect(history).toHaveCSS('background-image','none');
    await expect(history).toHaveCSS('backdrop-filter','none');
    if(size.width>=1100){
      await expect(input).toBeVisible();
      const bounds=await input.boundingBox(),side=await history.boundingBox();
      expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(side!.x+1);
      await expect(input).toHaveValue('Локальный черновик: задача о процентах');
    }else{
      await expect(input).toBeHidden();
    }
    await history.getByRole('button',{name:'Закрыть историю'}).click();
    await expect(input).toBeVisible();
    await expect(input).toHaveValue('Локальный черновик: задача о процентах');
    await expectNoHorizontalScroll(page);
    await page.emulateMedia({contrast:'more'});
    await expect(root).toHaveCSS('background-image','none');
    await expect(root).toHaveCSS('background-color','rgb(255, 255, 255)');
  });
}
