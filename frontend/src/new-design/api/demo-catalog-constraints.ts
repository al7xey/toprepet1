import type {Api} from './contract';
import type {Tutor} from './types';
/** Demo filtering also operates on the full sorted set, never just the first page. */
export function localCatalogConstraints(base:Api):Api {
 return {...base,async listTutors(filter){
   const {durationMin,lessonFormat,lessonBudgetMax,...rest}=filter;
   if(!durationMin&&!lessonFormat&&lessonBudgetMax==null)return base.listTutors(filter);
   const rows:Tutor[]=[];let cursor:string|null=null;
   do {
     const page=await base.listTutors({...rest,limit:50,cursor});
     rows.push(...page.items.filter(t=>(!durationMin||t.durations?.includes(durationMin))&&(!lessonFormat||[lessonFormat,'both'].includes(t.lessonFormat??''))&&(lessonBudgetMax==null||durationMin!=null&&Math.round(t.studentPrice*durationMin/60)<=lessonBudgetMax)));
     cursor=page.nextCursor;
   }while(cursor);
   const start=Number(filter.cursor)||0,end=start+(filter.limit||8);
   return {items:rows.slice(start,end),total:rows.length,nextCursor:end<rows.length?String(end):null};
 }};
}
