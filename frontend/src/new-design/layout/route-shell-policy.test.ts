import {describe,expect,it} from 'vitest';
import {routeShellPolicy} from './route-shell-policy';
import type {Role} from '../api/types';

const session=(role:Role|null,checking=false,error:string|null=null)=>({user:role?{id:'owner',role}:null,checking,error});
describe('persistent frame policy',()=>{
 it('keeps authenticated workspaces guarded before a verified identity and role',()=>{
  for(const path of ['/me/account','/me/chats/assistant','/book/tutor','/tutor/profile/edit','/admin/metrics','/account/subscription','/checkout/id']){
   expect(routeShellPolicy(path,session(null))).toBeNull();
   expect(routeShellPolicy(path,session('student',true))).toBeNull();
   expect(routeShellPolicy(path,session('student',false,'Unavailable'))).toBeNull();
  }
  expect(routeShellPolicy('/tutor/lessons',session('student'))).toBeNull();
  expect(routeShellPolicy('/me/account',session('admin'))).toBeNull();
 });
 it('reuses the private frame for route destinations and signed-in public catalog',()=>{
  expect(routeShellPolicy('/me/account',session('student'))).toMatchObject({kind:'cabinet',role:'student'});
  expect(routeShellPolicy('/me/assistant/',session('student'))).toMatchObject({kind:'cabinet',role:'student'});
  expect(routeShellPolicy('/teachers',session('student'))).toMatchObject({kind:'cabinet',role:'student'});
  expect(routeShellPolicy('/learn/maths/task',session('tutor'))).toMatchObject({kind:'cabinet',role:'tutor'});
  expect(routeShellPolicy('/admin/documents',session('admin'))).toMatchObject({kind:'cabinet',role:'admin'});
 });
 it('distinguishes true chat thread and list from public first message',()=>{
  expect(routeShellPolicy('/me/chats/assistant',session('student'))).toMatchObject({chat:'thread'});
  expect(routeShellPolicy('/tutor/chats/c-1',session('tutor'))).toMatchObject({chat:'thread'});
  expect(routeShellPolicy('/me/chats',session('student'))).toMatchObject({chat:'list'});
  expect(routeShellPolicy('/me/chats/new',session('student'))).toEqual({kind:'cabinet',role:'student',narrow:true});
  expect(routeShellPolicy('/me/chats/new',session(null))).toEqual({kind:'public',narrow:true});
  expect(routeShellPolicy('/me/chats/new',session('student',true))).toBeNull();
  expect(routeShellPolicy('/me/chats/new',session('tutor'))).toBeNull();
  expect(routeShellPolicy('/me/chats/new',session('admin'))).toBeNull();
 });
 it('keeps guest public and protected entry conditions distinct',()=>{
  for(const path of ['/','/teachers','/teachers/anna','/help','/login','/blog','/me/requests/new'])
   expect(routeShellPolicy(path,session(null))).toMatchObject({kind:'public'});
  expect(routeShellPolicy('/me/requests/new',session('student'))).toMatchObject({kind:'cabinet',role:'student'});
  expect(routeShellPolicy('/me/requests/new',session('tutor'))).toBeNull();
  expect(routeShellPolicy('/requests',session(null))).toBeNull();
  expect(routeShellPolicy('/onboarding',session(null))).toBeNull();
  expect(routeShellPolicy('/blog/admin',session(null))).toBeNull();
  expect(routeShellPolicy('/me/unknown',session('student'))).toBeNull();
 });
})
