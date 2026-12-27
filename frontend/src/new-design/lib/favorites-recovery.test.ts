import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {Tutor} from '../api/types';

vi.mock('../api',()=>({api:{listFavorites:vi.fn(),setFavorite:vi.fn()}}));
vi.mock('../api/session',()=>({useSession:()=>({user:null})}));
import {api} from '../api';
import {Shortlist} from './favorites';

const a={id:'a',name:'A'} as Tutor,b={id:'b',name:'B'} as Tutor;
const list=vi.mocked(api.listFavorites);
const write=vi.mocked(api.setFavorite);
const flushed=async()=>{await Promise.resolve();await Promise.resolve()};
async function seeded(items:Tutor[]){list.mockResolvedValueOnce(items);const store=new Shortlist();store.reload();await flushed();return store}

describe('Saved tutors recovery',()=>{
  beforeEach(()=>vi.resetAllMocks());
  it('proves a lost add response by reading the actual list, without replay or replacing unrelated saves',async()=>{
    const store=await seeded([a]);write.mockRejectedValueOnce(new Error('lost'));list.mockResolvedValueOnce([b,a]);
    await store.set(b,true);
    expect(write).toHaveBeenCalledTimes(1);expect(list).toHaveBeenCalledTimes(2);
    expect(store.snapshot().list?.map(x=>x.id)).toEqual(['b','a']);expect(store.snapshot().announcement).toContain('в избранном');
  });
  it('proves a lost remove only when the desired exact tutor is absent',async()=>{
    const store=await seeded([a,b]);write.mockRejectedValueOnce(new Error('lost'));list.mockResolvedValueOnce([b]);
    await store.set(a,false);
    expect(write).toHaveBeenCalledTimes(1);expect(store.snapshot().list?.map(x=>x.id)).toEqual(['b']);
  });
  it('does not announce success when the read shows the write did not happen',async()=>{
    const store=await seeded([a]);write.mockRejectedValueOnce(new Error('lost'));list.mockResolvedValueOnce([a]);
    await expect(store.set(b,true)).rejects.toThrow('lost');
    expect(write).toHaveBeenCalledTimes(1);expect(list).toHaveBeenCalledTimes(2);expect(store.snapshot().announcement).toBe('');
    expect(store.snapshot().list?.map(x=>x.id)).toEqual(['a']);
  });
  it('defers refresh while writes are active and coalesces repeated clicks',async()=>{
    const store=await seeded([a]);let finish!:()=>void;
    write.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve}));
    list.mockResolvedValueOnce([b,a]);
    const pending=store.set(b,true);
    store.reload();store.reload();
    expect(list).toHaveBeenCalledTimes(1);
    finish();await pending;await flushed();
    expect(list).toHaveBeenCalledTimes(2);expect(store.snapshot().list?.map(x=>x.id)).toEqual(['b','a']);
    expect(store.snapshot().busy.size).toBe(0);
  });
  it('invalidates an in-flight read before a write so its stale error cannot hide the successful operation',async()=>{
    const store=await seeded([a]);let reject!:()=>void;
    list.mockImplementationOnce(()=>new Promise((_,fail)=>{reject=()=>fail(new Error('stale read'))}));
    store.reload();let finish!:()=>void;write.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
    list.mockResolvedValueOnce([b,a]);const pending=store.set(b,true);
    reject();await flushed();expect(store.snapshot().error).toBeNull();
    finish();await pending;await flushed();expect(store.snapshot().list?.map(x=>x.id)).toEqual(['b','a']);
  });
  it('a stale response from a superseded navigation cannot replace the current list',async()=>{
    const store=new Shortlist();let finish!:(value:Tutor[])=>void;
    list.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
    store.reload();store.reload();expect(list).toHaveBeenCalledTimes(1);
    store.invalidate();list.mockResolvedValueOnce([b]);store.reload();await flushed();
    finish([a]);await flushed();expect(store.snapshot().list?.map(x=>x.id)).toEqual(['b']);
  });
});
