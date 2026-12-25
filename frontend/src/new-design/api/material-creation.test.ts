import {expect,it} from 'vitest';
import {createHttpApi} from './http';
import {createMockApi} from './mock';

const input={title:'Синтетический разбор',subject:'Математика',body:'Пример упражнения'};
it('sends an optional stable header and reads the exact creation receipt without a POST',async()=>{
  const calls:{url:string;init?:RequestInit}[]=[];
  const api=createHttpApi('https://example.invalid',async(url,init)=>{
    calls.push({url:String(url),init});
    const material={id:'tm-1',...input,createdAt:'2026-01-01T00:00:00Z'};
    return Response.json(init?.method==='POST'?material:{status:'created',material});
  });
  await api.addMaterial(input,'receipt-key');await api.addMaterial(input);
  expect(await api.getMaterialCreation('receipt-key')).toEqual({status:'created',material:expect.objectContaining(input)});
  expect(new Headers(calls[0].init?.headers).get('Idempotency-Key')).toBe('receipt-key');
  expect(new Headers(calls[1].init?.headers).has('Idempotency-Key')).toBe(false);
  expect(calls[2].url).toBe('https://example.invalid/tutor/materials?creationKey=receipt-key');expect(calls[2].init?.method).toBe('GET');
  const legacy=createHttpApi('https://example.invalid',async()=>Response.json([]));
  await expect(legacy.getMaterialCreation('receipt-key')).rejects.toMatchObject({status:0});
});

it('demo receipts deduplicate same payload, reject mismatch and never resurrect a removed material',async()=>{
  const api=createMockApi();await api.login('ekaterina@toprepet.ru','demo');const key='material-receipt-unit';
  expect(await api.getMaterialCreation(key)).toEqual({status:'not_found'});
  const created=await api.addMaterial(input,key);
  expect((await api.addMaterial({...input,title:' '+input.title+' '},key)).id).toBe(created.id);
  expect(await api.getMaterialCreation(key)).toEqual({status:'created',material:created});
  await expect(api.addMaterial({...input,body:'Другой текст'},key)).rejects.toMatchObject({status:409,code:'idempotency_conflict'});
  await api.removeMaterial(created.id);expect(await api.getMaterialCreation(key)).toEqual({status:'removed'});
  await expect(api.addMaterial(input,key)).rejects.toMatchObject({status:409,code:'material_deleted'});
  expect((await api.listMyMaterials()).some(m=>m.id===created.id)).toBe(false);
});
