import type {ReactNode} from 'react';
import type {Query} from '../../api/hooks';
import type {Lesson} from '../../api/types';
import {MissingRecord, QueryView} from '../../ui';

/** Stale lesson links have one permanent exit. Connection failures keep Retry. */
export function LessonQueryView({query,role,pendingHeader,children}:{
  query:Query<Lesson>; role:'student'|'tutor'; pendingHeader?:ReactNode; children:(lesson:Lesson)=>ReactNode;
}){
  if(query.data===undefined && (query.status===403 || query.status===404))
    return <MissingRecord title="Урок недоступен" to={role==='student'?'/me/lessons':'/tutor/lessons'} action="К моим урокам"/>;
  return <>{query.data===undefined && pendingHeader}<QueryView query={query}>{children}</QueryView></>;
}
