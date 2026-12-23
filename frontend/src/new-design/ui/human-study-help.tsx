import {useState} from 'react';
import {Button} from './index';
export type HelpChoice='idle'|'offered'|'declined';
export type HelpAction='not_understood'|'decline';
/** Secondary, voluntary action for a repeated difficulty; never sends the dialogue elsewhere. */
export function HumanStudyHelp({status,change,catalog}:{status:HelpChoice;change:(action:HelpAction)=>Promise<void>|void;catalog?:string|null}){
  const [pending,setPending]=useState(false),[error,setError]=useState('');
  const choose=async(action:HelpAction)=>{setPending(true);setError('');try{await change(action);}catch{setError('Не удалось сохранить выбор. Попробуйте ещё раз.');}finally{setPending(false);}};
  if(status==='declined')return null;
  const subject=catalog?.startsWith('/teachers?')?new URLSearchParams(catalog.split('?')[1]).get('subject')?.trim():undefined;
  return <div className="study-actions" aria-label="Помощь по сложной теме">
    {status==='idle'?<Button type="button" size="s" variant="line" disabled={pending} onClick={()=>void choose('not_understood')}>Не понял</Button>:<>
      <Button to={catalog||'/teachers'} size="s" variant="line">Найти преподавателя</Button>
      <Button to="/me/requests/new" state={{assistantDraft:{subjects:subject?[subject]:[],description:'Хочу разобраться в сложной теме.',goal:'',level:'',schedule:[],strictBudget:false}}} size="s" variant="line">Составить заявку</Button>
      <Button type="button" size="s" variant="line" disabled={pending} onClick={()=>void choose('decline')}>Продолжить без преподавателя</Button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
