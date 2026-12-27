type Instant=string|number|Date;
const formats=new Map<string,Intl.DateTimeFormat>();
function formatter(locale:string,zone:string|undefined,options:Intl.DateTimeFormatOptions){
  const key=JSON.stringify([locale,zone,options]);
  const cached=formats.get(key);if(cached)return cached;
  const created=new Intl.DateTimeFormat(locale,{timeZone:zone,...options});
  if(formats.size>=80)formats.clear();
  formats.set(key,created);return created;
}
function parts(value:Instant,zone?:string){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return null;
  let timeZone=zone;
  try {formatter('ru-RU',timeZone,{}).format(date);} catch {timeZone=undefined;}
  const format=(options:Intl.DateTimeFormatOptions)=>formatter('ru-RU',timeZone,options).format(date);
  const pieces=formatter('en-CA',timeZone,{year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const key=['year','month','day'].map(name=>pieces.find(p=>p.type===name)?.value).join('-');
  return {key,format,date};
}
export function chatDayKey(value:Instant,zone?:string){return parts(value,zone)?.key??'';}
export function chatClock(value:Instant,zone?:string){return parts(value,zone)?.format({hour:'2-digit',minute:'2-digit',hourCycle:'h23'})??'—';}
export function chatDate(value:Instant,zone?:string,now:Date=new Date()){
  const entry=parts(value,zone),current=parts(now,zone);
  if(!entry||!current)return 'Дата неизвестна';
  return entry.format({day:'numeric',month:'short',...(entry.key.slice(0,4)!==current.key.slice(0,4)?{year:'numeric'}:{})}).replace(/\.$/,'');
}
export function chatRowTime(value:Instant,zone?:string,now:Date=new Date()){
  return chatDayKey(value,zone)&&chatDayKey(value,zone)===chatDayKey(now,zone)?chatClock(value,zone):chatDate(value,zone,now);
}
export function chatDayTitle(value:Instant,zone?:string,now:Date=new Date()){
  const entry=parts(value,zone),current=parts(now,zone);
  if(!entry||!current)return 'Дата неизвестна';
  if(entry.key===current.key)return 'Сегодня';
  const yesterday=new Date(current.key+'T00:00:00Z');yesterday.setUTCDate(yesterday.getUTCDate()-1);
  if(entry.key===yesterday.toISOString().slice(0,10))return 'Вчера';
  return entry.format({day:'numeric',month:'long',...(entry.key.slice(0,4)!==current.key.slice(0,4)?{year:'numeric'}:{})});
}
export function chatFullTime(value:Instant,zone?:string){
  return parts(value,zone)?.format({day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'})??'Дата неизвестна';
}
