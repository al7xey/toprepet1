import type {Lesson,StudyRequest} from '../api/types';

export type LessonResult='all'|'completed'|'cancelled'|'missed'|'disputed';
export const lessonResults:ReadonlyArray<{value:LessonResult;label:string}>= [
  {value:'all',label:'Все прошедшие'},{value:'completed',label:'Только проведенные'},{value:'cancelled',label:'Отмененные записи'},{value:'missed',label:'Пропущенные уроки'},{value:'disputed',label:'С обращением'},
];
export function lessonResult(value:string|null):LessonResult {
  return lessonResults.some(r=>r.value===value)?value as LessonResult:'all';
}
export function fitsLesson(result:LessonResult,status:Lesson['status']):boolean{
  return result==='all'||(result==='completed' && status==='completed')||(result==='cancelled'&&['cancelled','declined','expired'].includes(status))||(result==='missed'&&['no_show_student','no_show_tutor'].includes(status))||(result==='disputed'&&status==='disputed');
}
export function lessonArchivePath(result:LessonResult) {
  return '/me/lessons?scope=past'+(result==='all'?'':'&result='+result);
}

export type RequestResult='all'|'booked'|'expired'|'closed';
export const requestResults:ReadonlyArray<{value:RequestResult;label:string}>=[
  {value:'all',label:'Все закрытые'},{value:'booked',label:'Записались'},{value:'expired',label:'Срок истек'},{value:'closed',label:'Сняты с публикации'},
];
export function requestResult(value:string|null):RequestResult {
  return requestResults.some(r=>r.value===value)?value as RequestResult:'all';
}
export const isCurrentRequest = (status: StudyRequest['status']) => status==='open'||status==='paused';
export function fitsRequest(result:RequestResult,status:StudyRequest['status']) {
  return !isCurrentRequest(status)&&(result==='all'||result===status);
}
export function requestArchivePath(result:RequestResult) {
  return '/me/requests?status=closed'+(result==='all'?'':'&result='+result);
}
/** Only the archive filter from this own list is accepted. A changed status
 * must lead to the relevant current list instead of a filter where it vanished. */
export function requestBackPath(status:StudyRequest['status']|undefined,from:unknown){
  if(status&&isCurrentRequest(status))return '/me/requests';
  const base='/me/requests?status=closed';
  if(typeof from==='string'&&/^\/me\/requests\?status=closed(?:&result=(booked|expired|closed))?$/.test(from)) {
    const result=requestResult(new URLSearchParams(from.split('?')[1]).get('result'));
    if(!status||fitsRequest(result,status))return requestArchivePath(result);
  }
  return status?base:'/me/requests';
}
