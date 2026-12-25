import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

for(const size of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  test(`ИИ-чат ${size.width}: общий стеклянный холст, история сохраняет черновик`,async({page,baseURL,browserName})=>{
    test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Локальные демонстрационные данные');
    await page.setViewportSize(size);
    await login(page,'student');
    await page.goto('/me/chats/assistant');
    const input=page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});
    await expect(input).toBeVisible();
    await expect(page.getByText(/^Привет! Я ИИ-помощник/)).toBeVisible();
    const workspace=page.locator('.assistant-workspace');
    const root=workspace.locator(':scope > .tg-main');
    await expect(root).toHaveCSS('background-image','none');
    await expect(root).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    if(size.width>=961) {
      await expect(workspace).toHaveCSS('background-image',/linear-gradient.*rgba\(/);
      await expect(workspace).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
    await expect(root).toHaveCSS('backdrop-filter','none');
    if(process.env.TOPREPET_ASSISTANT_PROOF){
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:`${process.env.TOPREPET_ASSISTANT_PROOF}/assistant-${size.width}-${browserName}.png`,animations:'disabled'});
    }
    const initialMessages=await workspace.locator('.as-item').count();
    for(const [label,prompt] of [
      ['Разобрать задачу','Объясни по шагам, как '],
      ['Проверить решение','Проверь моё решение: '],
      ['Найти репетитора','Подбери репетитора по '],
    ]){
      const choice=page.getByRole('button',{name:label,exact:true});
      await expect(choice).toBeVisible();
      expect(await choice.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      await choice.click();
      await expect(input).toHaveValue(prompt);
      await expect(input).toBeFocused();
      await expect(workspace.locator('.as-item')).toHaveCount(initialMessages);
      await input.fill('');
    }
    await input.fill('Локальный черновик: задача о процентах');
    await page.getByRole('button',{name:'История разговоров с ИИ-помощником'}).click();
    const history=page.locator('.as-history-pane');
    await expect(history).toBeVisible();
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
