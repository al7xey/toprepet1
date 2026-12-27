import {expect, test} from '@playwright/test';
import {quizGroup,percentages} from './study-answers';
import {desktopScale,expectNoHorizontalScroll} from './helpers';
for(const width of [390,1440]){
  test.describe(`Ответ в тесте · ${width}px`,()=>{
    test.use({viewport:{width,height:width===390?844:900},hasTouch:width===390,isMobile:width===390});
    test('Тап выбирает нейтральное стекло с одним краем, клавиатура сохраняет фокус',async({page})=>{
      await page.goto('/learn/math/percent?practice=library');
      const group=quizGroup(page,percentages.quiz[0]);
      const first=group.getByRole('radio',{name:percentages.quiz[0].options[0],exact:true});
      const second=group.getByRole('radio',{name:percentages.quiz[0].options[1],exact:true});
      const card=first.locator('..');
      const lens=group.locator('.trk-choice-optic');
      const align = async (option: typeof card) => {
        await expect.poll(async () => {
          const [surface, row] = await Promise.all([lens.boundingBox(), option.boundingBox()]);
          if (!surface || !row) return Infinity;
          return Math.max(Math.abs(surface.x-row.x), Math.abs(surface.y-row.y), Math.abs(surface.width-row.width), Math.abs(surface.height-row.height));
        }).toBeLessThan(2);
      };
      if(width===390)await card.tap();else await card.click();
      await expect(first).toBeChecked();
      await card.scrollIntoViewIfNeeded();
      if(process.env.STUDY_MATERIAL_CAPTURE)await page.screenshot({path:process.env.STUDY_MATERIAL_CAPTURE+'-'+width+'.png'});
      await align(card);
      const material=await lens.evaluate(el=>{
        const css=getComputedStyle(el);
        const probe=document.createElement('span');probe.style.background='var(--choice-pressed-glass)';el.append(probe);
        const expected=getComputedStyle(probe).backgroundImage;probe.remove();
        return {outline:css.outlineStyle,width:css.outlineWidth,shadow:css.boxShadow,background:css.backgroundImage,expected};
      });
      expect(material.outline).toBe('none');
      expect(material.shadow).toBe('none');
      await expect(card).toHaveCSS('box-shadow',/rgb\(48, 49, 57\).*2px inset/);
      await expect(second.locator('..')).not.toHaveCSS('box-shadow',/rgb\(48, 49, 57\).*2px inset/);
      expect(material.background).toBe(material.expected);expect(material.background).not.toBe('none');
      const colors=[...material.background.matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/g)];
      expect(colors.length).toBeGreaterThanOrEqual(2);expect(colors.every(([,r,g,b])=>r===g&&g===b)).toBe(true);
      await expect(second).not.toBeChecked();
      await first.press('ArrowDown');await expect(second).toBeChecked();await expect(second).toBeFocused();
      await align(second.locator('..'));
      const keyboard=()=>second.locator('..').evaluate(el=>({style:getComputedStyle(el).outlineStyle,width:parseFloat(getComputedStyle(el).outlineWidth)}));
      await expect.poll(async()=> (await keyboard()).style).toBe('solid');
      expect((await keyboard()).width * await desktopScale(page)).toBeGreaterThanOrEqual(1.95);
      // A real pointer action after keyboard selection clears the local modality.
      if(width===390)await card.tap();else await card.click();
      await expect(first).toBeChecked();
      await expect.poll(()=>card.evaluate(el=>getComputedStyle(el).outlineStyle)).toBe('none');
      await expectNoHorizontalScroll(page);
    });
  });
}
