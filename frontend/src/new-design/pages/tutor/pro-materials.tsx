import '../../ui/plan-material.css';
import '../shared/subscription-cta.css';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import './pro-materials-layout.css';
import {api,ApiError} from '../../api';
import {useSession} from '../../api/session';
import {useMutation,useQuery} from '../../api/hooks';
import type {ProMaterialDraft,ProMaterialInput} from '../../api/types';
import {AppLayout} from '../../layout/layouts';
import {Button,Card,ConfirmDialog,EmptyState,FormError,PageHeader,SelectField,TextArea,TextField,useToast} from '../../ui';

const formats = [
  {value:'plan',label:'План занятия'},
  {value:'tasks',label:'Практические задания'},
  {value:'test',label:'Проверочная работа'},
  {value:'homework',label:'Домашняя работа'},
  {value:'explain',label:'Объяснение темы'},
  {value:'errors',label:'Разбор ошибок'},
];

function emptyForm():ProMaterialInput {return {kind:'plan',topic:'',level:'',goal:''};}
// In-memory only; the working form is not written to persistent browser storage.
let work:{owner:string;until:number;form:ProMaterialInput;id:string|null;edits:Map<string,string>}|undefined;
function workingCopy(owner:string){
  if(!work||work.owner!==owner||work.until<Date.now())
    work={owner,until:Date.now()+30*60000,form:emptyForm(),id:null,edits:new Map()};
  return work;
}
function DraftCard({draft,canEdit,expanded,onExpand,onSaved,onDelete,onExpired}:{expanded:boolean;onExpand:()=>void;draft:ProMaterialDraft;canEdit:boolean;onSaved:(draft:ProMaterialDraft)=>void;onDelete:()=>void;onExpired:()=>void}){
  const toast=useToast();
  const {user}=useSession();
  const owner=user?.id??'';
  const [body,setBody] = useState(()=>workingCopy(owner).edits.get(draft.id)??draft.body);
  const save = useMutation((value:string)=>api.updateProMaterial!(draft.id,value));
  useEffect(()=>{if(save.errorCode==='pro_required')onExpired();},[save.errorCode,onExpired]);
  const submit = async () => {
    const saved=await save.run(body);
    if(saved){workingCopy(owner).edits.delete(draft.id);setBody(saved.body);onSaved(saved);toast('Черновик сохранен');}
  };
  return <Card>
    <h2 className="trk-cardtitle" data-pro-draft-title={draft.id} tabIndex={-1}>{draft.topic}</h2>
    <p>{formats.find(f=>f.value===draft.kind)?.label} · {draft.level}</p>
    <Button size="s" variant="line" aria-expanded={expanded} aria-controls={'draft-'+draft.id} onClick={onExpand}>{expanded?'Свернуть текст':'Открыть текст'}</Button>
    {!expanded && body!==draft.body && <p className="muted sm">Есть несохраненные изменения</p>}
    <div id={'draft-'+draft.id} hidden={!expanded}>
    <TextArea label="Черновик" value={body} rows={10} maxLength={8000} readOnly={!canEdit} disabled={save.pending} onChange={e=>{const value=e.target.value;save.reset();const edits=workingCopy(owner).edits;if(value===draft.body)edits.delete(draft.id);else edits.set(draft.id,value);setBody(value);}}/>
    {!canEdit&&body!==draft.body&&<p>Изменения не сохранены. Вы можете скопировать введённый текст.</p>}
    <FormError error={save.error}/>
    <div style={{display:'grid',gap:'0.75rem',marginTop:'1rem'}}>
      {canEdit && <Button onClick={()=>void submit()} loading={save.pending} disabled={!body.trim()||body===draft.body} block>Сохранить</Button>}
      <Button variant="line" onClick={onDelete} disabled={save.pending} block>Удалить черновик</Button>
    </div></div>
  </Card>;
}

export default function ProMaterialsPage(){
  const q = useQuery(api.proMaterials?'pro-materials':null,()=>api.proMaterials!());
  const {user}=useSession();
  const owner=user?.id??'';
  const [form,setForm] = useState<ProMaterialInput>(()=>workingCopy(owner).form);
  const requestId = useRef<string|null>(workingCopy(owner).id);
  const [removing,setRemoving] = useState<ProMaterialDraft|null>(null);
  const draftList = useRef<HTMLDivElement>(null);
  const shelfTitle = useRef<HTMLHeadingElement>(null);
  const nextAfterDelete = useRef<number|null>(null);
  const [expanded,setExpanded] = useState<string|null|undefined>(undefined);
  const [unconfirmedDeletes,setUnconfirmedDeletes] = useState<Set<string>>(new Set());
  const rememberDelete=(id:string,value:boolean)=>setUnconfirmedDeletes(previous=>{
    const next=new Set(previous);if(value)next.add(id);else next.delete(id);return next;
  });
  const checkingDelete=!!removing && unconfirmedDeletes.has(removing.id);
  const openedDraft = useRef<string|null>(null);
  useLayoutEffect(()=>{
    const id=openedDraft.current;
    if(!id)return;
    const heading=Array.from(draftList.current?.querySelectorAll<HTMLHeadingElement>('[data-pro-draft-title]')??[])
      .find(node=>node.dataset.proDraftTitle===id);
    if(!heading)return;
    openedDraft.current=null;
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start',behavior:'instant'});
  },[q.data?.drafts]);
  useLayoutEffect(()=>{
    if(removing || nextAfterDelete.current===null)return;
    const i=nextAfterDelete.current;nextAfterDelete.current=null;
    const headings=draftList.current?.querySelectorAll<HTMLHeadingElement>('[data-pro-draft-title]');
    const target=headings?.[i]??headings?.[i-1]??shelfTitle.current;
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
  },[removing]);
  const create = useMutation((input:ProMaterialInput & {requestId:string})=>api.createProMaterial!(input));
  const remove = useMutation(async(id:string)=>{
    const verify = async()=>{
      const remote=await api.proMaterials!();
      if(remote.drafts.some(d=>d.id===id)){rememberDelete(id,false);throw new ApiError('Черновик остался в библиотеке. Его можно удалить повторно.');}
      return true;
    };
    if(unconfirmedDeletes.has(id))return verify();
    try { await api.deleteProMaterial!(id);return true; }
    catch(error){
      if(error instanceof ApiError && error.status>0 && error.status<500 && ![404,408].includes(error.status))throw error;
      rememberDelete(id,true);return verify();
    }
  });
  const reload=q.reload;
  useEffect(()=>{if(create.errorCode==='pro_required')reload();},[create.errorCode,reload]);
  const changeForm = (next:ProMaterialInput)=>{create.reset();const copy=workingCopy(owner);copy.id=null;copy.form=next;requestId.current=null;setForm(next);};
  const submit = async()=>{
    if(!q.data?.canCreate)return;
    const id=requestId.current??crypto.randomUUID();
    requestId.current=id;workingCopy(owner).id=id;
    const draft=await create.run({...form,requestId:id});
    if(draft){
      openedDraft.current=draft.id;setExpanded(draft.id);
      q.setData(current=>({...current!,drafts:[draft,...(current?.drafts??[]).filter(d=>d.id!==draft.id)]}));
      changeForm({...emptyForm(),kind:form.kind});
    }
  };
  return <AppLayout role="tutor" narrow>
    <PageHeader title="Помощник преподавателя" back={{to:'/tutor/materials',label:'В материалы'}}/>
    {!api.proMaterials?<EmptyState icon="book" title="Помощник пока недоступен" text="Бесплатные материалы можно добавлять в свою анкету." actions={<Button to="/tutor/materials">К материалам</Button>} />:
    q.error?<Card><FormError error={q.error}/><Button onClick={q.reload}>Повторить</Button></Card>:
    !q.data?<output>Загружаем черновики…</output>:<>
      {(q.data.canCreate||!!form.topic||!!form.level||!!form.goal)?<Card className="p-pro-new">
        <h2 className="trk-cardtitle">Новый материал</h2>
        <p>Локальные шаблоны, без внешнего ИИ.</p>
        {!q.data.canCreate&&<p>Доступ Pro закончился. Введённые поля остались на экране, но черновик не создан.</p>}
        <form className="lr-form" onSubmit={e=>{e.preventDefault();void submit();}}>
          <SelectField label="Вид материала" options={formats} value={form.kind} disabled={create.pending||!q.data.canCreate} onChange={e=>changeForm({...form,kind:e.target.value as ProMaterialInput['kind']})}/>
          <TextField label="Тема" placeholder="Например, квадратные уравнения" required maxLength={120} value={form.topic} readOnly={create.pending||!q.data.canCreate} onChange={e=>changeForm({...form,topic:e.target.value})}/>
          <TextField label="Уровень" placeholder="Например, 8 класс" required maxLength={80} value={form.level} readOnly={create.pending||!q.data.canCreate} onChange={e=>changeForm({...form,level:e.target.value})}/>
          <TextArea label="Цель занятия" hint="Без имён и контактов учеников." rows={3} required maxLength={240} value={form.goal} readOnly={create.pending||!q.data.canCreate} onChange={e=>changeForm({...form,goal:e.target.value})}/>
          <FormError error={create.error}/>
          <Button type="submit" loading={create.pending} disabled={!q.data.canCreate||!form.topic.trim()||!form.level.trim()||!form.goal.trim()||q.data.drafts.length>=50} block>Создать черновик</Button>
          {!q.data.canCreate&&q.data.available&&<Button to="/account/subscription?product=pro" className="p-subscription-cta">Перейти к Pro</Button>}
          {q.data.drafts.length>=50&&<p>Достигнут лимит в 50 черновиков.</p>}
        </form>
      </Card>:<Card className={q.data.available ? 'plan-surface plan-surface--pro' : undefined}>
        <h2 className="trk-cardtitle">{q.data.available ? 'Новые материалы с Pro' : 'Помощник недоступен'}</h2>
        <p>{!q.data.available?'Бесплатные материалы в анкете остаются доступны.':q.data.drafts.length?'Сохранённые черновики доступны для чтения. Для создания и редактирования нужен Pro.':'Создавайте и редактируйте планы, задания, объяснения и другие учебные черновики с Pro.'}</p>
        {q.data.available&&<Button to="/account/subscription?product=pro" className="p-subscription-cta">Перейти к Pro</Button>}
      </Card>}
      <h2 ref={shelfTitle} tabIndex={-1} className="trk-cardtitle" style={{marginTop:'1.5rem'}}>Мои черновики</h2>
      {!q.data.drafts.length?<p>Пока нет сохранённых черновиков.</p>:
        <div ref={draftList} className="lh-list">{q.data.drafts.map((draft,i)=><DraftCard key={draft.id} expanded={expanded===undefined?i===0:expanded===draft.id} onExpand={()=>setExpanded((expanded===undefined?i===0:expanded===draft.id)?null:draft.id)} draft={draft} canEdit={!!q.data?.canCreate} onSaved={saved=>q.setData(current=>({...current!,drafts:(current?.drafts??[]).map(d=>d.id===saved.id?saved:d)}))} onExpired={q.reload} onDelete={()=>{remove.reset();setRemoving(draft);}}/>)}</div>}
    </>}
    <ConfirmDialog open={removing!==null} onClose={()=>{if(!remove.pending)setRemoving(null);}} title="Удалить черновик?" text={checkingDelete?'Проверьте, остался ли черновик в библиотеке.':`Будет удален черновик «${removing?.topic ?? ''}». Восстановить его не получится.`} confirmLabel={checkingDelete?'Проверить удаление':'Удалить'} variant={checkingDelete?'primary':'danger'} pending={remove.pending} error={remove.error} onConfirm={async()=>{if(removing&&await remove.run(removing.id)){nextAfterDelete.current=q.data?.drafts.findIndex(d=>d.id===removing.id)??0;rememberDelete(removing.id,false);workingCopy(owner).edits.delete(removing.id);q.setData(current=>({...current!,drafts:(current?.drafts??[]).filter(d=>d.id!==removing.id)}));setRemoving(null);}}}/>
  </AppLayout>;
}
