import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {clearFirstMessageDraft,newFirstMessageDraft,readFirstMessageDraft,storeFirstMessageDraft} from './first-message-draft';
beforeEach(()=>{
 const values=new Map<string,string>();
 vi.stubGlobal('sessionStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('binds an opaque draft to its intended tutor, token, tab and claimed account',()=>{
 const d=newFirstMessageDraft('tutor-a','Частное сообщение');
 expect(d.token).not.toContain(d.text);expect(d.token).not.toBe(d.sendId);expect(storeFirstMessageDraft(d)).toBe(true);
 expect(readFirstMessageDraft('wrong',d.tutor,null)).toBeNull();
 expect(readFirstMessageDraft(d.token,'tutor-b',null)).toBeNull();
 storeFirstMessageDraft({...d,owner:'student-one',text:''});
 expect(readFirstMessageDraft(d.token,d.tutor,'student-one')?.text).toBe('');
 expect(readFirstMessageDraft(d.token,d.tutor,'student-two')).toBeNull();expect(readFirstMessageDraft(d.token,d.tutor,null)).toBeNull();
 clearFirstMessageDraft();expect(readFirstMessageDraft(d.token,d.tutor,'student-one')).toBeNull();
});
it('removes expired drafts; rejects oversize payloads and fails safely without browser storage',()=>{
 vi.useFakeTimers();const d=newFirstMessageDraft('t','Текст');storeFirstMessageDraft(d);
 vi.advanceTimersByTime(30*60000);expect(readFirstMessageDraft(d.token,d.tutor,null)).toBeNull();
 const fresh=newFirstMessageDraft('t','x'.repeat(2001));storeFirstMessageDraft(fresh);expect(readFirstMessageDraft(fresh.token,'t',null)).toBeNull();
 vi.stubGlobal('sessionStorage',undefined);expect(storeFirstMessageDraft(d)).toBe(false);expect(readFirstMessageDraft(d.token,d.tutor,null)).toBeNull();
});
it('accepts 2000 Unicode code points, not just 2000 UTF-16 units',()=>{
 const draft=newFirstMessageDraft('t','🙂'.repeat(2000));storeFirstMessageDraft(draft);
 expect(readFirstMessageDraft(draft.token,'t',null)?.text).toBe(draft.text);
 storeFirstMessageDraft({...draft,text:draft.text+'🙂'});expect(readFirstMessageDraft(draft.token,'t',null)).toBeNull();
});
