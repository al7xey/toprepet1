import {useEffect,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {useSession} from '../../api/session';
import {attemptKey} from '../../lib/study-attempt';
import {bindClaim,dropClaim,prepareClaim,receiveClaim} from '../../lib/guest-test-claim';
import type {LibraryTopic} from '../../api/public-study';
import {Button,Card} from '../../ui';

export function StartGuestSave({topic,choices,attemptId}:{topic:LibraryTopic;choices:number[];attemptId:string}){
  const nav=useNavigate(),loc=useLocation();const [failed,setFailed]=useState(false);
  return <><Button variant="line" onClick={()=>{
    if(!prepareClaim(attemptId,attemptKey(topic),choices)){setFailed(true);return;}
    const search=new URLSearchParams(loc.search);search.set('claim',attemptId);
    void nav('/login?next='+encodeURIComponent(loc.pathname+'?'+search));
  }}>Сохранить в своём профиле</Button>{failed&&<p>Не удалось сохранить попытку в этой вкладке. Результат остаётся здесь.</p>}</>;
}
export function ConfirmGuestSave({topic,save,pending}:{topic:LibraryTopic;save:(answers:Record<number,string>,id:string)=>Promise<boolean>;pending:boolean}){
  const {user}=useSession();const nav=useNavigate();const loc=useLocation();
  const id=new URLSearchParams(loc.search).get('claim'),owner=user?.role==='student'?user.id:'';
  const [claim]=useState(()=>owner?receiveClaim(id,attemptKey(topic),owner,topic.quiz.length):null);
  useEffect(()=>{if(claim&&owner)bindClaim(claim,owner);},[claim,owner]);
  if(!id||!owner)return null;
  const clean=(saved=false)=>{const search=new URLSearchParams(loc.search);search.delete('claim');dropClaim();void nav({pathname:loc.pathname,search:search.toString()},{replace:true,state:saved?{confirmedStudyAttempt:window.history.state?.studyAttempt}:undefined});};
  if(!claim||claim.choices.some((x,i)=>x>=topic.quiz[i].options.length))return <Card><p>Гостевая попытка недоступна или срок переноса истёк.</p><Button variant="line" onClick={()=>clean()}>Закрыть</Button></Card>;
  return <Card><h3 className="trk-cardtitle">Сохранить гостевой результат?</h3><p>В профиль «{user?.name}» будет добавлена одна попытка. Преподавателю результат не отправится.</p>
    <Button disabled={pending} onClick={()=>{const answers=Object.fromEntries(claim.choices.map((x,i)=>[i,String(x)]));
      void save(answers,claim.id).then(ok=>{if(ok)clean(true);});}}>Добавить в мой профиль</Button>
    <Button variant="line" disabled={pending} onClick={()=>clean()}>Не сохранять</Button></Card>;
}
