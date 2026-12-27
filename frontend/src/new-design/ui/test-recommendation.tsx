import {useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {api} from '../api';
import {useSession} from '../api/session';
import {useQuery} from '../api/hooks';
import {practicePath,type LibraryTopic} from '../api/public-study';
import {Button} from './index';

export function ShareStudyTest({topic}:{topic:LibraryTopic}){
  const {user}=useSession(),[url,setUrl]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState(false);
  if(user?.role!=='tutor'||!api.recommendTest||!topic.quiz.length)return null;
  const share=async()=>{
    setPending(true);setNotice('');
    try{
      const ref=await api.recommendTest!(topic.subjectKey,topic.slug,!!topic.included);
      const target=new URL(import.meta.env.BASE_URL.replace(/\/$/,'')+practicePath(topic),window.location.origin);
      target.searchParams.set('recommendation',ref.id);const value=target.toString();setUrl(value);
      try{await navigator.clipboard.writeText(value);setNotice('Ссылка скопирована.');}
      catch{setNotice('Скопируйте ссылку ниже.');}
    }catch{setNotice('Не удалось создать ссылку. Проверьте, что ваша анкета и тест опубликованы.');}
    finally{setPending(false);}
  };
  return <div className="p-study-links">
    <Button type="button" variant="line" size="s" disabled={pending} onClick={()=>void share()}>Рекомендовать тест</Button>
    {url&&<label>Ссылка для ученика<input readOnly value={url} onFocus={e=>e.target.select()}/></label>}
    {notice&&<output>{notice}</output>}
  </div>;
}

export function TestRecommendationResult({topic}:{topic:LibraryTopic}){
  const [params]=useSearchParams();const ref=params.get('recommendation')||'';
  const valid=/^qr-[a-f0-9]{32}$/.test(ref);
  const q=useQuery(valid&&api.testRecommendedBy?'test-ref:'+topic.subjectKey+':'+topic.slug+':'+!!topic.included+':'+ref:null,()=>api.testRecommendedBy!(topic.subjectKey,topic.slug,ref,!!topic.included));
  if(!valid || !api.testRecommendedBy || (!q.loading&&!q.data))return null;
  return <div className="p-study-links">
    {q.data&&<><p>Рекомендовал преподаватель: <strong>{q.data.name}</strong></p>
      <Button to={'/teachers/'+encodeURIComponent(q.data.id)} size="s" variant="line">Анкета преподавателя</Button></>}
    <Button to="/teachers" size="s" variant="line">Все репетиторы</Button>
  </div>;
}
