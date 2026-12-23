import {expect,it} from 'vitest';
import type {Api} from './contract';
import type {Tutor} from './types';
import {localCatalogConstraints} from './demo-catalog-constraints';
it('filters the complete offline catalogue before paginating, never inventing format or duration',async()=>{
 const all=Array.from({length:61},(_,n)=>({id:String(n),durations:n<50?[]:[45],studentPrice:n===59?1201:1200,lessonFormat:n===60?'in_person':'both'} as Tutor));
 const base={listTutors:async({cursor}:{cursor?:string|null})=>{const n=Number(cursor)||0;return {items:all.slice(n,n+50),total:61,nextCursor:n+50<all.length?String(n+50):null};}} as Api;
 const wrapped=localCatalogConstraints(base),f={durationMin:45,lessonFormat:'online' as const,lessonBudgetMax:900,limit:4};
 const page=await wrapped.listTutors(f);expect(page.total).toBe(9);expect(page.items.map(r=>r.id)).toEqual(['50','51','52','53']);
 const last=await wrapped.listTutors({...f,cursor:'8'});expect(last.items.map(r=>r.id)).toEqual(['58']);expect(last.nextCursor).toBeNull();
});
