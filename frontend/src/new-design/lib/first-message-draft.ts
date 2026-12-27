import {CHAT_MESSAGE_LIMIT,textLength} from './request-limits';
const key='toprepet:first-contact-draft:v1';
type Draft={token:string;tutor:string;text:string;until:number;owner:string|null;sendId:string};
export function clearFirstMessageDraft(){try{sessionStorage.removeItem(key);}catch{/* disabled storage */}}
export function storeFirstMessageDraft(d:Draft){try{sessionStorage.setItem(key,JSON.stringify(d));return true;}catch{return false;}}
export function newFirstMessageDraft(tutor:string,text:string): Draft{
  return {token:crypto.randomUUID(),sendId:crypto.randomUUID(),tutor,text,owner:null,until:Date.now()+30*60000};
}
export function readFirstMessageDraft(token:string|null,tutor:string,owner:string|null):Draft|null{
  if(!token)return null;
  try{
    const d=JSON.parse(sessionStorage.getItem(key)??'null') as Draft|null;
    if(!d)return null;
    if(!Number.isFinite(d.until)||d.until<=Date.now()){clearFirstMessageDraft();return null;}
    if(d.token!==token||d.tutor!==tutor||typeof d.text!=='string'||(!d.text.trim()&&!d.owner)||textLength(d.text.trim())>CHAT_MESSAGE_LIMIT||d.owner&&owner!==d.owner)return null;
    return d;
  }catch{return null;}
}
