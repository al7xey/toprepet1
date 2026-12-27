import {useEffect,useRef,useState} from 'react';
import {useLocation,useNavigate,useSearchParams} from 'react-router-dom';
import {api} from '../../api';
import {useMutation,useQuery} from '../../api/hooks';
import {RequireRole,useSession} from '../../api/session';
import {AppLayout,PublicLayout} from '../../layout/layouts';
import {Avatar,Button,Card,ErrorState,FormError,MissingRecord,PageHeader,TextArea} from '../../ui';
import {authPath} from '../auth/navigation';
import {CHAT_MESSAGE_LIMIT,textLength} from '../../lib/request-limits';
import {clearFirstMessageDraft,newFirstMessageDraft,readFirstMessageDraft,storeFirstMessageDraft} from '../../lib/first-message-draft';
import NewChatPage from './new';
import {guestContactBack} from '../../lib/guest-contact-return';
import './first-message.css';

export default function NewChatEntry(){
  const {user,checking,error}=useSession(),[p]=useSearchParams(),tutor=p.get('tutor')??'',token=p.get('draft');
  if(!checking&&!error&&tutor&&(!user||user.role==='student'&&token))
    return <FirstMessage key={JSON.stringify([tutor,token,user?.id])} tutor={tutor} token={token} owner={user?.id??null}/>;
  return <RequireRole role="student"><NewChatPage/></RequireRole>;
}
function FirstMessage({tutor,token,owner}:{tutor:string;token:string|null;owner:string|null}){
  const nav=useNavigate(),location=useLocation(),query=useQuery('first-recipient:'+tutor+':'+(owner??'guest'),()=>api.getTutor(tutor));
  const back=guestContactBack(location.state,tutor);
  const [draft]=useState(()=>readFirstMessageDraft(token,tutor,owner)),[value,setValue]=useState(draft?.text??'');
  const [storageError,setStorageError]=useState(''),retry=useRef({text:draft?.text??'',id:draft?.sendId??crypto.randomUUID()});
  useEffect(()=>{if(draft&&owner)storeFirstMessageDraft({...draft,owner});},[draft,owner]);
  const length=textLength(value.trim());
  const tooLong=length>CHAT_MESSAGE_LIMIT;
  const href='/me/chats/new?'+new URLSearchParams({tutor});
  const send=useMutation(async()=>{
    if(!owner||!draft||!value.trim()||tooLong)throw new Error('Проверьте черновик.');
    const current=await api.me();
    if(current?.id!==owner||current.role!=='student'||!current.emailVerified)throw new Error('Для отправки подтвердите почту ученика.');
    if(!readFirstMessageDraft(token,tutor,owner))throw new Error('Срок черновика истёк. Начните новое сообщение.');
    const chat=await api.openConversation(tutor);
    if(chat.blocked||chat.tutorId!==tutor||chat.studentId!==owner)throw new Error('Переписка недоступна.');
    if(retry.current.text!==value.trim())retry.current={text:value.trim(),id:crypto.randomUUID()};
    storeFirstMessageDraft({...draft,owner,text:value.trim(),sendId:retry.current.id});
    await api.sendMessage(chat.id,value.trim(),retry.current.id);return chat.id;
  },'Сообщение не отправлено. Проверьте связь и попробуйте снова.');
  const edit=(text:string)=>{
    setValue(text);
    setStorageError('');
    if(draft&&owner){
      if(retry.current.text!==text.trim())retry.current={text:text.trim(),id:crypto.randomUUID()};
      if(textLength(text.trim())>CHAT_MESSAGE_LIMIT){setStorageError('Длинный черновик сохранится после сокращения.');return;}
      if(!storeFirstMessageDraft({...draft,owner,text,sendId:retry.current.id}))setStorageError('Черновик доступен пока открыта эта страница.');
    }
  };
  const resume=()=>{
    if(!length||tooLong)return;
    const d=newFirstMessageDraft(tutor,value.trim());
    if(!storeFirstMessageDraft(d)){setStorageError('Браузер не разрешил сохранить черновик. Скопируйте текст перед входом.');return;}
    void nav(authPath('/login',href+'&draft='+d.token));
  };
  const content=<div className="trk-stack first-message-page"><PageHeader center title="Сообщение" back={back} />
    {query.loading?<output>Открываем анкету…</output>:query.status===403||query.status===404||query.data?.canContact===false?<MissingRecord title="Переписка недоступна" to="/teachers" action="К каталогу"/>:query.error?<ErrorState text={query.error} onRetry={query.reload}/>:token&&!draft?<Card><p>Черновик недоступен в этой вкладке или его срок истёк.</p><Button to={'/teachers/'+encodeURIComponent(tutor)+'/'}>К анкете</Button></Card>:<Card>
      <form className="first-message-form" onSubmit={async e=>{e.preventDefault();if(owner){const id=await send.run();if(id){clearFirstMessageDraft();void nav('/me/chats/'+id,{replace:true});}}else resume();}}>
        <div className="first-message-recipient"><Avatar size={40} name={query.data?.name??''} photo={query.data?.photo}/><div><span className="muted sm">Кому</span><h2 className="first-message-name">{query.data?.name}</h2></div></div>
        <TextArea label="Ваше сообщение" rows={4} value={value} disabled={send.pending} hint={length>=CHAT_MESSAGE_LIMIT-100?`${length} из ${CHAT_MESSAGE_LIMIT} символов`:undefined} error={tooLong?'Сократите сообщение перед отправкой.':undefined} onChange={e=>edit(e.target.value)}/>
        <FormError error={storageError||send.error}/>{!owner&&<p className="first-message-notice">После входа черновик останется здесь. Вы сами подтвердите отправку.</p>}<Button type="submit" disabled={!length||tooLong||send.pending}>{owner?'Отправить сообщение':'Войти и продолжить'}</Button>
        {owner&&draft&&<Button variant="line" disabled={send.pending} onClick={()=>{clearFirstMessageDraft();void nav('/teachers/'+encodeURIComponent(tutor)+'/',{replace:true});}}>Не отправлять</Button>}
      </form>
    </Card>}</div>;
  return owner ? <AppLayout role="student" narrow>{content}</AppLayout> : <PublicLayout narrow>{content}</PublicLayout>;
}
