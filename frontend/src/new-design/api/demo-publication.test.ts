import {expect,it,vi} from 'vitest';
import type {Api} from './contract';
import {guardOfflineSubmission} from './demo-publication';

it('never calls legacy publication for a fresh static draft; HTTP and existing records are unchanged',async()=>{
 const draft={status:'draft',name:'Синтетический преподаватель'};
 const submit=vi.fn(async()=>({status:'published'}));
 const base={mode:'mock',getMyProfile:async()=>draft,submitMyProfile:submit} as unknown as Api;
 const guarded=guardOfflineSubmission(base);
 await expect(guarded.submitMyProfile()).rejects.toMatchObject({code:'offline_draft'});
 expect(submit).not.toHaveBeenCalled();expect((await guarded.getMyProfile()).status).toBe('draft');
 draft.status='published';await guarded.submitMyProfile();expect(submit).toHaveBeenCalledTimes(1);
 const http={...base,mode:'http' as const};expect(guardOfflineSubmission(http)).toBe(http);
});
