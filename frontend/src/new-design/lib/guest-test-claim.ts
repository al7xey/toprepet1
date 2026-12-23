// A single deliberate handoff in this tab. No address, answers or result in the URL.
const key='toprepet:guest-test-handoff:v1';
type Claim={id:string;signature:string;choices:number[];until:number;owner?:string};
export function dropClaim(){try{sessionStorage.removeItem(key);}catch{/* storage unavailable */}}
export function prepareClaim(id:string,signature:string,choices:number[]){
  try{sessionStorage.setItem(key,JSON.stringify({id,signature,choices,until:Date.now()+30*60_000}));return true;}catch{return false;}
}
export function receiveClaim(id:string|null,signature:string,owner:string,length:number): Claim|null{
  try{
    if(!id)return null;
    const item=JSON.parse(sessionStorage.getItem(key)??'null') as Claim|null;
    if(item && (!Number.isFinite(item.until)||item.until<=Date.now())){dropClaim();return null;}
    if(!item||item.id!==id||item.signature!==signature||item.owner&&item.owner!==owner||
      !Array.isArray(item.choices)||item.choices.length!==length||!item.choices.every(n=>Number.isInteger(n)&&n>=0))return null;
    return item;
  }catch{return null;}
}
export function bindClaim(claim:Claim,owner:string){
  try{const current=JSON.parse(sessionStorage.getItem(key)??'null') as Claim|null;
    if(current?.id===claim.id&&(!current.owner||current.owner===owner))sessionStorage.setItem(key,JSON.stringify({...current,owner}));
  }catch{/* unavailable */}
}
